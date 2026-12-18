/**
 * The relayer engine: scan each route's source for its event, keep the messages, deliver the ready ones, and repeat
 * until a round observes nothing new. One lock serializes every operation, so deliveries happen in observation order
 * and a snapshot never sees a half-done round.
 *
 * @since 0.0.1
 */
import * as Deferred from "effect/Deferred"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import type * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import { createPublicClient, encodePacked, type Hex, keccak256, type PrivateKeyAccount, webSocket } from "viem"

import * as DevnetError from "../../../effect/DevnetError.ts"
import type * as Isolation from "../../../effect/Isolation.ts"
import type * as Relayer from "../../../effect/Relayer.ts"
import type * as Route from "../../../effect/Route.ts"
import { execute } from "./deliver.ts"

/**
 * What the relayer remembers, as one immutable value: snapshots keep it, reverts put it back.
 *
 * @internal
 */
export interface State {
  readonly cursors: ReadonlyMap<string, bigint>
  readonly messages: ReadonlyMap<Hex, Relayer.Message>
  readonly mode: Relayer.Mode
  readonly failure?: DevnetError.DevnetError | undefined
  readonly generation: number
}

const relayFailure = (route: string, phase: DevnetError.RelayFailed["phase"], detail: string, extra?: {
  readonly messageId?: Hex | undefined
  readonly cause?: unknown
}) =>
  new DevnetError.DevnetError({
    module: "Relayer",
    method: phase === "loop" ? "flush" : phase,
    reason: new DevnetError.RelayFailed({ route, phase, detail, messageId: extra?.messageId, cause: extra?.cause })
  })

// A route function may return a value, a promise or an effect.
const lift = <A>(route: string, phase: DevnetError.RelayFailed["phase"], f: () => Route.Result<A>, messageId?: Hex) =>
  Effect.suspend((): Effect.Effect<A, DevnetError.DevnetError> => {
    const fail = (cause: unknown) =>
      relayFailure(route, phase, cause instanceof Error ? cause.message : String(cause), { messageId, cause })
    try {
      const result = f()
      if (Effect.isEffect(result)) return Effect.mapError(result as Effect.Effect<A, unknown>, fail)
      if (typeof (result as PromiseLike<A>)?.then === "function") {
        return Effect.tryPromise({ try: () => Promise.resolve(result as PromiseLike<A>), catch: fail })
      }
      return Effect.succeed(result as A)
    } catch (cause) {
      return Effect.fail(fail(cause))
    }
  })

const matches = (message: Relayer.Message, filter: Relayer.MessageFilter | undefined) => {
  if (filter === undefined) return true
  const routes = filter.route === undefined
    ? undefined
    : typeof filter.route === "string"
    ? [filter.route]
    : filter.route
  const statuses = filter.status === undefined
    ? undefined
    : typeof filter.status === "string"
    ? [filter.status]
    : filter.status
  return (routes === undefined || routes.includes(message.route)) &&
    (statuses === undefined || statuses.includes(message.status)) &&
    (filter.id === undefined || filter.id === message.id)
}

const delayOf = (mode: Relayer.Mode) => typeof mode === "string" ? undefined : mode.delayed

/**
 * Starts the relayer over its routes in the current scope.
 *
 * @internal
 */
export const makeEngine = Effect.fnUntraced(function*(input: {
  readonly routes: ReadonlyArray<Route.Any>
  readonly endpoint: (name: string) => Route.Endpoint
  readonly relayer: PrivateKeyAccount
  readonly mode: Relayer.Mode
  readonly maxFlushRounds: number
  readonly deliveryTimeout: Duration.Input
  /** Runs the routes' setup: false in a worker attached to a running devnet. */
  readonly setup: boolean
}) {
  const routes = new Map(input.routes.map((route) => [route.id, route]))
  const lock = yield* Semaphore.make(1)
  const events = yield* PubSub.unbounded<Relayer.Event>()
  const timeoutMillis = Duration.toMillis(Duration.fromInputUnsafe(input.deliveryTimeout))
  const context = (route: Route.Any): Route.Context => ({
    source: input.endpoint(route.source),
    destination: input.endpoint(route.destination),
    relayer: input.relayer,
    chain: input.endpoint
  })

  if (input.setup) {
    for (const route of input.routes) if (route.setup !== undefined) yield* route.setup(context(route))
  }
  for (const route of input.routes) {
    const disconnect = route.connect?.(context(route))
    if (disconnect !== undefined) yield* Effect.addFinalizer(() => Effect.sync(disconnect))
  }

  // Cursors start at the sources' heads: what happened before the relayer started is not relayed.
  const cursors = new Map<string, bigint>()
  for (const route of input.routes) {
    cursors.set(route.id, yield* context(route).source.handle.use((client) => client.getBlockNumber()))
  }
  const state = yield* Ref.make<State>({ cursors, messages: new Map(), mode: input.mode, generation: 0 })
  const publish = (event: Relayer.Event) => PubSub.publish(events, event)
  const update = (message: Relayer.Message) =>
    Ref.update(state, (current) => ({ ...current, messages: new Map(current.messages).set(message.id, message) }))

  const scanRoute = Effect.fnUntraced(function*(route: Route.Any) {
    const ctx = context(route)
    const source = ctx.source.handle
    const head = yield* source.use((client) => client.getBlockNumber())
    const current = yield* Ref.get(state)
    const from = (current.cursors.get(route.id) ?? head) + BigInt(1)
    if (from > head) return []
    const address = typeof route.watch.address === "function" ? route.watch.address(ctx) : route.watch.address
    const logs = yield* source.use((client) =>
      client.getLogs({
        address: address as never,
        event: route.watch.event,
        fromBlock: from,
        toBlock: head,
        strict: true
      })
    ).pipe(
      Effect.mapError((cause) => relayFailure(route.id, "decode", `reading logs failed: ${cause.message}`, { cause }))
    )
    const ordered = [...(logs as unknown as ReadonlyArray<Route.WatchedLog>)].sort((a, b) =>
      a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1
    )
    const delay = delayOf(current.mode)
    const timestamps = new Map<bigint, bigint>()
    const observed: Array<Relayer.Message> = []
    for (const log of ordered) {
      const payload = yield* lift(route.id, "decode", () => route.decode(log, ctx))
      if (payload === undefined) continue
      const id = route.messageId?.(payload, log) ??
        keccak256(encodePacked(["string", "bytes32", "uint256"], [route.id, log.transactionHash, BigInt(log.logIndex)]))
      if ((yield* Ref.get(state)).messages.has(id)) continue
      if (!timestamps.has(log.blockNumber)) {
        const block = yield* source.use((client) => client.getBlock({ blockNumber: log.blockNumber }))
        timestamps.set(log.blockNumber, block.timestamp)
      }
      const timestamp = timestamps.get(log.blockNumber)!
      const message: Relayer.Message = {
        id,
        route: route.id,
        source: {
          chain: route.source,
          blockNumber: log.blockNumber,
          blockHash: log.blockHash,
          transactionHash: log.transactionHash,
          logIndex: log.logIndex,
          timestamp
        },
        payload,
        status: "pending",
        readyAt: delay === undefined ? undefined : {
          block: delay.blocks === undefined ? undefined : log.blockNumber + BigInt(delay.blocks),
          time: delay.seconds === undefined ? undefined : timestamp + BigInt(delay.seconds)
        }
      }
      yield* update(message)
      yield* publish({ _tag: "MessageObserved", message })
      observed.push(message)
    }
    yield* Ref.update(state, (current) => ({ ...current, cursors: new Map(current.cursors).set(route.id, head) }))
    return observed
  })

  // `heads` holds each source's head for one flush round: a round reads a chain's head once, not once per message.
  const isReady = Effect.fnUntraced(function*(
    message: Relayer.Message,
    heads: Map<string, { readonly number: bigint; readonly timestamp: bigint }>
  ) {
    if (message.readyAt === undefined) return true
    const chain = message.source.chain
    let head = heads.get(chain)
    if (head === undefined) {
      head = yield* input.endpoint(chain).handle.use((client) => client.getBlock())
      heads.set(chain, head)
    }
    return (message.readyAt.block === undefined || head.number >= message.readyAt.block) &&
      (message.readyAt.time === undefined || head.timestamp >= message.readyAt.time)
  })

  // Delivers one message; a revert the route parks returns undefined.
  const deliverMessage = Effect.fnUntraced(function*(message: Relayer.Message) {
    const route = routes.get(message.route)!
    const ctx = context(route)
    const attempt = Effect.gen(function*() {
      if (route.validate !== undefined) yield* route.validate(message.payload, ctx)
      const plan = yield* lift(route.id, "plan", () => route.plan(message.payload, ctx), message.id)
      return yield* execute({
        route: route.id,
        messageId: message.id,
        destination: ctx.destination.handle,
        relayer: input.relayer,
        timeoutMillis
      }, plan)
    })
    const outcome = yield* Effect.result(attempt)
    if (Result.isSuccess(outcome)) {
      const delivered: Relayer.Message = { ...message, status: "delivered", dependency: undefined }
      yield* update(delivered)
      const delivery: Relayer.Delivery = {
        message: delivered,
        destination: route.destination,
        destinationTransactionHash: outcome.success?.transactionHash,
        receipt: outcome.success
      }
      yield* publish({ _tag: "MessageDelivered", delivery })
      return delivery
    }
    const error = outcome.failure
    const revert = error.reason._tag === "RelayFailed" ? error.reason.revert : undefined
    const park = revert === undefined
      ? undefined
      : route.onRevert?.(
        { selector: revert.selector as Hex | undefined, data: revert.data as Hex | undefined },
        message.payload
      )
    if (park !== undefined && "delivered" in park) {
      const delivered: Relayer.Message = { ...message, status: "delivered", dependency: undefined }
      yield* update(delivered)
      const delivery: Relayer.Delivery = {
        message: delivered,
        destination: route.destination,
        destinationTransactionHash: undefined,
        receipt: undefined
      }
      yield* publish({ _tag: "MessageDelivered", delivery })
      return delivery
    }
    if (park !== undefined) {
      const parked: Relayer.Message = { ...message, status: "parked", dependency: park.park }
      yield* update(parked)
      yield* publish({ _tag: "MessageParked", message: parked, dependency: park.park })
      return undefined
    }
    const failedMessage: Relayer.Message = { ...message, status: "failed" }
    yield* update(failedMessage)
    yield* publish({ _tag: "MessageFailed", message: failedMessage, error })
    return yield* Effect.fail(error)
  })

  const selected = (route: Relayer.MessageFilter["route"]) => {
    const ids = route === undefined ? [...routes.keys()] : typeof route === "string" ? [route] : [...route]
    for (const id of ids) {
      if (!routes.has(id)) return Effect.fail(relayFailure(id, "plan", `the relayer has no route ${id}`))
    }
    return Effect.succeed(ids.map((id) => routes.get(id)!))
  }

  const scanUnlocked = (route: Relayer.MessageFilter["route"]) =>
    Effect.flatMap(selected(route), (chosen) => Effect.map(Effect.forEach(chosen, scanRoute), (lists) => lists.flat()))

  // Parked messages whose dependency was delivered are pending again.
  const unpark = Ref.update(state, (current) => {
    let messages: Map<Hex, Relayer.Message> | undefined
    for (const message of current.messages.values()) {
      if (message.status !== "parked" || message.dependency === undefined) continue
      if (current.messages.get(message.dependency)?.status !== "delivered") continue
      messages ??= new Map(current.messages)
      messages.set(message.id, { ...message, status: "pending", dependency: undefined })
    }
    return messages === undefined ? current : { ...current, messages }
  })

  const flushUnlocked = Effect.fnUntraced(function*(route: Relayer.MessageFilter["route"]) {
    const chosen = (yield* selected(route)).map((entry) => entry.id)
    const deliveries: Array<Relayer.Delivery> = []
    for (let round = 0; round < input.maxFlushRounds; round++) {
      const observed = yield* scanUnlocked(route)
      yield* unpark
      const pending = [...(yield* Ref.get(state)).messages.values()].filter((message) =>
        message.status === "pending" && chosen.includes(message.route)
      )
      let delivered = 0
      const heads = new Map<string, { readonly number: bigint; readonly timestamp: bigint }>()
      for (const message of pending) {
        if (!(yield* isReady(message, heads))) continue
        const delivery = yield* deliverMessage(message)
        if (delivery !== undefined) {
          deliveries.push(delivery)
          delivered++
        }
      }
      if (observed.length === 0 && delivered === 0) return deliveries
    }
    const busy = [
      ...new Set(
        [...(yield* Ref.get(state)).messages.values()].filter((message) => message.status === "pending").map((
          message
        ) => message.route)
      )
    ]
    return yield* relayFailure(
      busy.join(", ") || chosen.join(", "),
      "loop",
      `still observing new messages after ${input.maxFlushRounds} rounds`
    )
  })

  const locked = Semaphore.withPermit(lock)

  const findUndelivered = (message: Relayer.Message | Hex) =>
    Effect.flatMap(Ref.get(state), (current) => {
      const id = typeof message === "string" ? message : message.id
      const found = current.messages.get(id)
      if (found === undefined) {
        return Effect.fail(relayFailure("relayer", "deliver", `no message ${id}`, { messageId: id }))
      }
      if (found.status === "delivered") {
        return Effect.fail(
          relayFailure(found.route, "deliver", `message ${id} was already delivered`, { messageId: id })
        )
      }
      return Effect.succeed(found)
    })

  const list = (filter?: Relayer.MessageFilter) =>
    Effect.map(
      Ref.get(state),
      (current) => [...current.messages.values()].filter((message) => matches(message, filter))
    )

  // auto mode: one flush per new source head, from the chains' WebSocket subscriptions; a failure is kept for the
  // next flush or wait.
  const ticks = yield* Queue.unbounded<number>()
  const auto = (mode: Relayer.Mode) => mode === "auto" || (typeof mode !== "string" && mode.delayed.auto === true)
  const sources = [...new Set(input.routes.map((route) => route.source))]
  const unwatch: Array<() => void> = []
  const sockets: Array<() => Promise<unknown>> = []
  // Unsubscribe, then close each socket: without reconnect the socket ends here, so nothing outlives the devnet.
  yield* Effect.addFinalizer(() =>
    Effect.andThen(
      Effect.sync(() => unwatch.forEach((stop) => stop())),
      Effect.promise(() => Promise.allSettled(sockets.map((close) => close())))
    )
  )
  for (const name of sources) {
    const handle = input.endpoint(name).handle
    // anvil serves WebSocket subscriptions on its HTTP port; other engines are relayed on flush only.
    if (handle.transport.engine !== undefined) continue
    const client = createPublicClient({
      transport: webSocket(handle.wsUrl, { retryCount: 0, reconnect: false, keepAlive: false })
    })
    sockets.push(() => client.transport.getRpcClient().then((socket) => socket.close()))
    unwatch.push(client.watchBlockNumber({
      emitOnBegin: false,
      onBlockNumber: () => void Queue.offerUnsafe(ticks, Ref.getUnsafe(state).generation),
      onError: () => undefined
    }))
  }
  yield* Effect.forkScoped(Effect.forever(Effect.gen(function*() {
    const batch = yield* Queue.takeAll(ticks)
    yield* locked(Effect.gen(function*() {
      // A queued head can belong to the test whose chains we just reverted.
      const current = yield* Ref.get(state)
      if (batch.at(-1) !== current.generation || !auto(current.mode)) return
      yield* flushUnlocked(undefined).pipe(
        Effect.catch((failure) => Ref.update(state, (next) => ({ ...next, failure })))
      )
    }))
  })))
  const surfaced = Effect.flatMap(
    Ref.modify(state, (current) => [current.failure, { ...current, failure: undefined }]),
    (error) => error === undefined ? Effect.void : Effect.fail(error)
  )

  const waitFor = (filter: Relayer.MessageFilter, options: { readonly timeout: Duration.Input }) =>
    Effect.scoped(Effect.gen(function*() {
      yield* locked(surfaced)
      const subscription = yield* PubSub.subscribe(events)
      const [existing] = yield* list(filter)
      if (existing !== undefined) return existing
      const found = yield* Deferred.make<Relayer.Message>()
      yield* Effect.forkScoped(Effect.forever(Effect.flatMap(PubSub.take(subscription), (event) => {
        const message = event._tag === "MessageDelivered" ? event.delivery.message : event.message
        return matches(message, filter) ? Deferred.succeed(found, message) : Effect.void
      })))
      return yield* Deferred.await(found)
    })).pipe(
      Effect.timeoutOrElse({
        duration: options.timeout,
        orElse: () =>
          Effect.fail(relayFailure(
            typeof filter.route === "string" ? filter.route : "relayer",
            "timeout",
            `no message matched within ${Duration.format(Duration.fromInputUnsafe(options.timeout))}`
          ))
      })
    )

  const service: Relayer.Service = {
    routes: [...routes.keys()],
    flush: (options) => locked(Effect.andThen(surfaced, flushUnlocked(options?.route))),
    scan: (options) => locked(scanUnlocked(options?.route)),
    pending: (filter) => list({ ...filter, status: "pending" }),
    messages: list,
    deliver: (message) =>
      locked(Effect.gen(function*() {
        const found = yield* findUndelivered(message)
        if (found.status === "dropped") {
          return yield* relayFailure(found.route, "deliver", `message ${found.id} was dropped`, {
            messageId: found.id
          })
        }
        const delivery = yield* deliverMessage(found)
        if (delivery === undefined) {
          return yield* relayFailure(found.route, "deliver", `message ${found.id} is waiting for another message`, {
            messageId: found.id
          })
        }
        return delivery
      })),
    drop: (message, options) =>
      locked(Effect.gen(function*() {
        const found = yield* findUndelivered(message)
        if (found.status === "dropped") return
        const dropped: Relayer.Message = { ...found, status: "dropped" }
        yield* update(dropped)
        yield* publish({ _tag: "MessageDropped", message: dropped, reason: options?.reason })
      })),
    waitFor,
    mode: Effect.map(Ref.get(state), (current) => current.mode),
    setMode: (mode) => locked(Ref.update(state, (current) => ({ ...current, mode }))),
    events: Stream.fromPubSub(events),
    propose: (options) =>
      locked(Effect.gen(function*() {
        const route = routes.get(options.route)
        if (route?.propose === undefined) {
          return yield* relayFailure(
            options.route,
            "plan",
            "the route has no proven tier; declare opWithdrawals({ tier: \"proven\" })"
          )
        }
        return yield* route.propose(context(route), options.l2BlockNumber)
      }))
  }

  const participant: Isolation.Participant = {
    identifier: "relayer",
    kind: "relayer",
    chains: [...new Set(input.routes.flatMap((route) => [route.source, route.destination]))],
    // While the chains are snapshotted or reverted, no flush runs.
    quiesce: Effect.asVoid(
      Effect.acquireRelease(Semaphore.take(lock, 1), () => Semaphore.release(lock, 1))
    ) as Effect.Effect<void, never, Scope.Scope>,
    snapshot: Ref.get(state),
    revert: (token) => Ref.update(state, (current) => ({ ...token as State, generation: current.generation + 1 }))
  }

  return { service, participant, state }
})
