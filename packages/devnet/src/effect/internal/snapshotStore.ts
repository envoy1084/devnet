/**
 * @since 0.0.1
 */
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Redacted from "effect/Redacted"
import * as Schedule from "effect/Schedule"
import * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import type { Hex } from "viem"

import type * as Chain from "../Chain.ts"
import * as DevnetError from "../DevnetError.ts"
import type * as Isolation from "../Isolation.ts"
import * as Source from "../Source.ts"
import * as StateFile from "../StateFile.ts"
import type { ChainConfig } from "./chainConfig.ts"
import type { chainParticipant } from "./chainParticipant.ts"
import { request } from "./chainUse.ts"

/**
 * A snapshot of a devnet: plain data, safe to clone and send to another process.
 *
 * @since 0.0.1
 */
export interface SnapshotValue {
  readonly _tag: "Snapshot"
  /** `"<devnet>/<generation>/<n>"`. */
  readonly id: string
  readonly devnet: string
  /** Bumped when the devnet reloads or a chain restarts; older snapshots are gone. */
  readonly generation: number
  /** The participants it covers, in snapshot order. */
  readonly participants: ReadonlyArray<string>
}

/**
 * The isolation counters of a devnet.
 *
 * @since 0.0.1
 */
export interface Stats {
  /** Snapshots that can still be reverted to, the baseline included. */
  readonly outstanding: number
  readonly reverts: number
  readonly reloads: number
  /** Participants whose last revert failed; the next reset reloads them. */
  readonly dirty: ReadonlyArray<string>
}

/**
 * How long a revert waits for the devnet's requests in flight to settle before it fails.
 *
 * @internal
 */
export const QuiesceTimeout: Context.Reference<Duration.Input> = Context.Reference<Duration.Input>(
  "devnet/Snapshot/QuiesceTimeout",
  { defaultValue: () => "2 seconds" }
)

/** @internal */
export interface StoreChain {
  readonly name: string
  readonly handle: Chain.Handle
  readonly declaration: ChainConfig
  readonly participant: ReturnType<typeof chainParticipant>
}

interface Entry {
  readonly snapshot: SnapshotValue
  readonly tokens: ReadonlyMap<string, unknown>
}

const notFound = (devnet: string, id: string) =>
  new DevnetError.DevnetError({
    module: "Snapshot",
    method: "revert",
    reason: new DevnetError.SnapshotNotFound({ chain: devnet, id })
  })

const quiesceFailed = (participant: string, detail: string) =>
  new DevnetError.DevnetError({
    module: "Snapshot",
    method: "revert",
    reason: new DevnetError.IsolationFailed({ participant, operation: "Quiesce", detail })
  })

/**
 * The snapshots of one running devnet, with its baseline and the isolation ladder.
 *
 * @internal
 */
export const makeStore = Effect.fnUntraced(function*(params: {
  readonly devnet: string
  readonly registry: Isolation.Registry
  readonly chains: ReadonlyArray<StoreChain>
}) {
  const { chains, devnet, registry } = params
  const lock = yield* Semaphore.make(1)
  const entries = new Map<string, Entry>()
  const order: Array<string> = []
  const dirty = new Set<string>()
  const baselineDumps = new Map<string, Hex>()
  let generation = 0
  let next = 0
  let baseline: SnapshotValue | undefined
  let reverts = 0
  let reloads = 0
  // The baseline as state files, written once per generation when a manifest asks for them.
  const files = new Map<string, StateFile.StateFile>()

  const forget = () => {
    files.clear()
    entries.clear()
    order.splice(0)
    for (const chain of chains) chain.participant.clear()
    generation++
    next = 0
  }

  const takeUnlocked = Effect.fnUntraced(function*(filter?: ReadonlyArray<string>) {
    const participants = (yield* registry.participants).filter((p) =>
      filter === undefined || filter.includes(p.identifier)
    )
    const tokens = new Map<string, unknown>(
      yield* Effect.forEach(
        participants,
        (participant) => Effect.map(participant.snapshot, (token) => [participant.identifier, token] as const),
        { concurrency: "unbounded" }
      )
    )
    const snapshot: SnapshotValue = {
      _tag: "Snapshot",
      id: `${devnet}/${generation}/${next++}`,
      devnet,
      generation,
      participants: participants.map((p) => p.identifier)
    }
    entries.set(snapshot.id, { snapshot, tokens })
    order.push(snapshot.id)
    return snapshot
  })

  // Waits, bounded, for every chain's requests in flight to settle and every participant to pause, so a write a
  // test left unawaited cannot land after the revert.
  const quiesce = Effect.gen(function*() {
    const limit = Duration.fromInputUnsafe(yield* QuiesceTimeout)
    const busy = () => chains.flatMap((chain) => chain.handle.transport.inFlight().map((m) => `${chain.name}: ${m}`))
    yield* Effect.sync(busy).pipe(
      Effect.repeat({ until: (methods) => methods.length === 0, schedule: Schedule.spaced("5 millis") }),
      Effect.timeoutOrElse({
        duration: limit,
        orElse: () =>
          Effect.fail(
            quiesceFailed(
              "devnet",
              `requests still in flight after ${Duration.format(limit)}: ${busy().join(", ")}`
            )
          )
      })
    )
    const scope = yield* Scope.make()
    for (const participant of yield* registry.participants) {
      if (participant.quiesce !== undefined) yield* participant.quiesce.pipe(Effect.provideService(Scope.Scope, scope))
    }
    return scope
  })

  const revertUnlocked = Effect.fnUntraced(function*(snapshot: SnapshotValue) {
    const entry = entries.get(snapshot.id)
    if (entry === undefined || snapshot.generation !== generation) return yield* notFound(devnet, snapshot.id)
    const paused = yield* quiesce
    const participants = (yield* registry.participants).filter((p) => entry.tokens.has(p.identifier)).reverse()
    yield* Effect.forEach(
      participants,
      (participant) =>
        participant.revert(entry.tokens.get(participant.identifier)).pipe(
          Effect.tapError(() => Effect.sync(() => dirty.add(participant.identifier)))
        ),
      { discard: true }
    ).pipe(Effect.ensuring(Scope.close(paused, Exit.void)))
    const position = order.indexOf(snapshot.id)
    for (const dropped of order.splice(position + 1)) {
      entries.delete(dropped)
    }
    reverts++
  })

  const dumpBaseline = Effect.forEach(chains, (chain) =>
    request(chain.handle.client, "anvil_dumpState").pipe(
      Effect.map((gzipHex) => baselineDumps.set(chain.name, gzipHex as Hex))
    ), { concurrency: "unbounded", discard: true })

  const establishUnlocked = Effect.gen(function*() {
    yield* dumpBaseline
    baseline = yield* takeUnlocked()
  })

  // Rung 4: every chain back to its baseline dump in place, then a new baseline.
  const reloadUnlocked = Effect.gen(function*() {
    for (const chain of chains) {
      const source = chain.declaration.source
      // A fork resets to its upstream at the same block; the baseline dump goes on top.
      const forking = Source.isFork(source)
        ? [{
          forking: {
            jsonRpcUrl: Redacted.value(source.urls[0]!),
            ...(source.blockNumber === undefined ? {} : { blockNumber: Number(source.blockNumber) })
          }
        }]
        : []
      yield* request(chain.handle.client, "anvil_reset", forking)
      const dump = baselineDumps.get(chain.name)
      // anvil_dumpState's gzip hex is what anvil_loadState takes.
      if (dump !== undefined) yield* request(chain.handle.client, "anvil_loadState", [dump])
      const interval = chain.declaration.timestampInterval
      yield* interval === "wall-clock"
        ? request(chain.handle.client, "anvil_removeBlockTimestampInterval")
        : request(chain.handle.client, "anvil_setBlockTimestampInterval", [interval])
    }
    forget()
    dirty.clear()
    reloads++
    baseline = yield* takeUnlocked()
  }).pipe(Effect.withSpan("Snapshot.reload"))

  return {
    take: (filter?: ReadonlyArray<string>) => lock.withPermits(1)(takeUnlocked(filter)),
    revert: (snapshot: SnapshotValue) => lock.withPermits(1)(revertUnlocked(snapshot)),
    /** Reverts to the baseline, reloading in place when the revert cannot work (rung 4). */
    reset: lock.withPermits(1)(
      Effect.gen(function*() {
        if (dirty.size === 0 && baseline !== undefined) {
          const reverted = yield* Effect.exit(revertUnlocked(baseline))
          if (Exit.isSuccess(reverted)) return
          // A failure that broke no participant (a request still in flight, say) is reported, not reloaded.
          if (dirty.size === 0) return yield* reverted
        }
        yield* reloadUnlocked
      })
    ),
    establishBaseline: lock.withPermits(1)(establishUnlocked),
    /** After a restart or crash: every snapshot is gone, and the baseline is taken again by `establishBaseline`. */
    invalidate: lock.withPermits(1)(Effect.sync(forget)),
    baseline: () => baseline,
    /** The baseline of one chain as a state file in `directory`, written the first time it is asked for. */
    baselineFile: (name: string, directory: string) =>
      lock.withPermits(1)(Effect.gen(function*() {
        const cached = files.get(name)
        if (cached !== undefined) return cached
        const chain = chains.find((candidate) => candidate.name === name)!
        const dumped = yield* StateFile.fromDump(chain.handle, baselineDumps.get(name)!, "accounts")
        const file = yield* StateFile.write(dumped, { directory, name: `${name}-${generation}` })
        files.set(name, file)
        return file
      })),
    stats: Effect.sync((): Stats => ({
      outstanding: entries.size,
      reverts,
      reloads,
      dirty: [...dirty]
    }))
  }
})

/** @internal */
export type Store = Effect.Success<ReturnType<typeof makeStore>>
