/**
 * The dev bundler's engine: its JSON-RPC methods, the three bundling modes, and its isolation participant. It keeps
 * no copy of the chain: receipts, nonces and lookups are read from the node on every request.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as FiberSet from "effect/FiberSet"
import * as Ref from "effect/Ref"
import * as Semaphore from "effect/Semaphore"
import {
  type Address,
  type Client,
  decodeErrorResult,
  encodeFunctionData,
  getAddress,
  type Hash,
  type Hex,
  numberToHex,
  toHex
} from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import * as DevnetError from "../../DevnetError.ts"
import type * as Isolation from "../../Isolation.ts"
import { decode, encode, handleOps, hashOf, nonceOf, type Operation } from "./codec.ts"
import { byAddress, type EntryPoint } from "./entryPoints.ts"
import { makeCompliance } from "./erc7562/admission.ts"
import { type Checked, checkValidation, type Compliance } from "./erc7562/check.ts"
import type { Limits } from "./erc7562/reputation.ts"
import { type BundlerRpcError, BundlerRpcError as RpcError, codes, internal, invalidParams } from "./errors.ts"
import { estimate } from "./estimation.ts"
import { executorKeys, makePool, type Pool, sendBundle } from "./executors.ts"
import { byHash, receipt } from "./lookup.ts"
import {
  add,
  type Admitted,
  type Bundling,
  empty,
  type Entry,
  nextBundle,
  queuedFor,
  remove,
  replacedBy,
  type State,
  withStatus
} from "./mempool.ts"
import { attempt, request } from "./node.ts"
import { checkedDelegation, delegationOverride, pendingBlock, validate, type Validation } from "./validation.ts"

/**
 * What the engine is built with.
 *
 * @internal
 */
export interface Config {
  readonly client: Client
  readonly chainId: number
  /** The chain it serves, for the isolation participant's identifier. */
  readonly chain: string
  readonly entryPoints: ReadonlyArray<EntryPoint>
  readonly bundling: Bundling
  readonly validation: Validation
  readonly executors: number
  readonly maxBundleSize: number
  readonly maxPerSender: number
  readonly replacementBumpPercent: number
  readonly margin: number
  readonly maxIterations: number
  readonly priorityFee: bigint
  readonly calldataFloor: boolean
  readonly compliance: Compliance
  /** ERC-7562 reputation in `full` mode: whether it is tracked, and the ERC's limits. */
  readonly reputation: { readonly tracking: boolean; readonly limits: Limits }
}

/**
 * The engine: requests by method, and the operations the Effect API offers directly.
 *
 * @internal
 */
export interface Engine {
  readonly handle: (method: string, params: ReadonlyArray<unknown>) => Effect.Effect<unknown, BundlerRpcError>
  readonly flush: Effect.Effect<ReadonlyArray<Hash>, BundlerRpcError>
  readonly setBundling: (mode: Bundling) => Effect.Effect<void>
  readonly dumpMempool: (entryPoint?: Address | undefined) => Effect.Effect<ReadonlyArray<unknown>, BundlerRpcError>
  readonly validate: (
    op: unknown,
    entryPoint: Address
  ) => Effect.Effect<Checked["report"], BundlerRpcError>
  readonly clear: Effect.Effect<void>
  readonly participant: Isolation.Participant
}

const pausePermits = 1_000_000

const isolationFailed = (operation: "Snapshot" | "Revert", detail: string) =>
  new DevnetError.DevnetError({
    module: "DevBundler",
    method: "participant",
    reason: new DevnetError.IsolationFailed({ participant: "bundler", operation, detail } as never)
  })

/** @internal */
export const make = Effect.fnUntraced(function*(config: Config) {
  const { client } = config
  const state = yield* Ref.make<State>(empty(config.bundling))
  const pools = new Map<string, Pool>()
  for (const entryPoint of config.entryPoints) {
    const accounts = executorKeys(entryPoint.version, config.executors)
    for (const account of accounts) {
      yield* request(client, "anvil_setBalance", [account.address, numberToHex(BigInt(10) ** BigInt(21))])
    }
    pools.set(entryPoint.address, yield* makePool(accounts))
  }
  const poolOf = (entryPoint: EntryPoint) => pools.get(entryPoint.address)!
  // Bundles take one permit; the isolation participant takes them all, so nothing is in flight during a revert.
  const pause = yield* Semaphore.make(pausePermits)
  // In immediate mode one sender's ops run one at a time; different senders in parallel.
  const senderLocks = new Map<string, Semaphore.Semaphore>()
  const senderLock = (entryPoint: EntryPoint, sender: Address) => {
    const key = `${entryPoint.address}:${sender.toLowerCase()}`
    let lock = senderLocks.get(key)
    if (lock === undefined) {
      lock = Semaphore.makeUnsafe(1)
      senderLocks.set(key, lock)
    }
    return lock
  }
  const fibers = yield* FiberSet.make()
  const drainLock = yield* Semaphore.make(1)

  const entryPointOf = (address: unknown) => {
    const entryPoint = typeof address === "string" ? byAddress(address) : undefined
    if (entryPoint === undefined || !config.entryPoints.includes(entryPoint)) {
      return Effect.fail(invalidParams(`EntryPoint ${String(address)} is not supported`))
    }
    return Effect.succeed(entryPoint)
  }

  const full = config.validation === "full"
  const compliance = yield* makeCompliance({
    client,
    state,
    compliance: config.compliance,
    limits: config.reputation.limits,
    tracking: full && config.reputation.tracking,
    entryPointOf
  })

  // Sends one bundle and records it; a reverted bundle (it should not, after the eth_call) fails its ops.
  const submit = Effect.fnUntraced(function*(
    entryPoint: EntryPoint,
    executor: PrivateKeyAccount,
    entries: ReadonlyArray<Pick<Entry, "op" | "hash" | "admitted">>
  ) {
    const sent = yield* sendBundle(client, entryPoint, executor, entries.map((entry) => entry.op))
    yield* Ref.update(state, (current) =>
      remove(
        current,
        entries.map((entry) => [entry.hash, { _tag: "submitted", transactionHash: sent.hash }] as const)
      ))
    // Inclusion counts only for ops full validation counted as seen.
    if (sent.success) {
      yield* compliance.included(
        entryPoint,
        entries.filter((entry) => entry.admitted !== undefined).map((entry) => entry.op)
      )
    }
    return sent.hash
  })

  // Builds and sends the bundles of one EntryPoint until nothing is eligible.
  const flushEntryPoint = (entryPoint: EntryPoint) =>
    poolOf(entryPoint).withExecutor(Effect.fnUntraced(function*(executor) {
      const hashes: Array<Hash> = []
      for (;;) {
        const now = (yield* pendingBlock(client)).timestamp
        const next = nextBundle(yield* Ref.get(state), entryPoint, now, config.maxBundleSize)
        const { expired } = next
        const bundle = full ? yield* compliance.throttle(entryPoint, next.bundle) : next.bundle
        if (expired.length > 0) {
          yield* Ref.update(state, (current) =>
            remove(
              current,
              expired.map((entry) => [entry.hash, { _tag: "rejected", reason: "expired" }] as const)
            ))
        }
        let candidates = [...bundle]
        // filterOps: an op that fails in the bundle's eth_call leaves it, with its reason.
        while (candidates.length > 0) {
          const outcome = yield* attempt(client, "eth_call", [
            {
              from: executor.address,
              to: entryPoint.address,
              data: handleOps(candidates.map((entry) => entry.op), entryPoint, executor.address),
              gas: numberToHex(30_000_000)
            },
            "latest",
            Object.assign({}, ...candidates.map((entry) => delegationOverride(entry.op) ?? {}))
          ])
          if (outcome.status === "success") break
          const failure = (() => {
            try {
              return decodeErrorResult({ abi: entryPoint.abi, data: outcome.data })
            } catch {
              return undefined
            }
          })()
          if (failure === undefined || !failure.errorName.startsWith("FailedOp")) {
            return yield* internal(`handleOps reverted: ${outcome.message}`, outcome.data)
          }
          const index = Number(failure.args![0])
          const dropped = candidates[index]!
          candidates = candidates.filter((_, position) => position !== index)
          yield* Ref.update(
            state,
            (current) => remove(current, [[dropped.hash, { _tag: "rejected", reason: String(failure.args![1]) }]])
          )
        }
        if (candidates.length === 0 && bundle.length === 0) {
          return hashes
        }
        if (candidates.length > 0) {
          hashes.push(yield* submit(entryPoint, executor, candidates))
        }
      }
    }))

  const flush = pause.withPermits(1)(
    Effect.map(
      Effect.forEach(config.entryPoints, flushEntryPoint),
      (perEntryPoint) => perEntryPoint.flat()
    )
  )

  // `auto`: each arrival wakes one drain; drains run one at a time, so the later one bundles what is left.
  const drain = drainLock.withPermits(1)(flush).pipe(
    Effect.catchCause((cause) => Effect.logWarning("devnet: the dev bundler's auto bundling failed", cause)),
    Effect.asVoid
  )

  const sendNow = (entryPoint: EntryPoint, op: Operation, hash: Hex) =>
    senderLock(entryPoint, op.sender).withPermits(1)(
      pause.withPermits(1)(
        poolOf(entryPoint).withExecutor(Effect.fnUntraced(function*(executor) {
          const { checked } = yield* validate(client, entryPoint, op, {
            mode: config.validation,
            compliance: yield* compliance.settings,
            immediate: true,
            executor: executor.address,
            chainId: config.chainId
          })
          const admitted = checked === undefined
            ? undefined
            : yield* compliance.admit(entryPoint, op, checked, undefined)
          if (admitted !== undefined) yield* compliance.seen(entryPoint, op, undefined)
          return yield* submit(entryPoint, executor, [{ op, hash, admitted }])
        }))
      )
    )

  const enqueue = Effect.fnUntraced(function*(entryPoint: EntryPoint, op: Operation, hash: Hex) {
    const current = yield* Ref.get(state)
    const replaced = replacedBy(current, entryPoint, op)
    const queued = queuedFor(current, entryPoint, op).filter((entry) => entry !== replaced)
    const onChain = yield* attempt(client, "eth_call", [
      {
        to: entryPoint.address,
        data: encodeFunctionData({
          abi: entryPoint.abi,
          functionName: "getNonce",
          args: [op.sender, nonceOf(op).key]
        } as never)
      },
      "latest"
    ])
    const next = onChain.status === "success"
      ? BigInt(onChain.data) & ((BigInt(1) << BigInt(64)) - BigInt(1))
      : BigInt(0)
    const before = queued.filter((entry) => nonceOf(entry.op).sequence < nonceOf(op).sequence)
    const { sequence } = nonceOf(op)
    if (replaced === undefined && sequence !== next + BigInt(before.length)) {
      return yield* invalidParams(
        sequence < next
          ? "AA25 invalid account nonce"
          : `nonce gap: expected sequence ${next + BigInt(before.length)}`
      )
    }
    if (before.length > 0 && entryPoint.version === "0.6") {
      return yield* invalidParams(
        "EntryPoint v0.6 cannot validate an op behind queued ops of its sender; send them one at a time"
      )
    }
    const executor = poolOf(entryPoint).accounts[0]!.address
    const { checked, ...validity } = yield* validate(client, entryPoint, op, {
      mode: config.validation,
      compliance: yield* compliance.settings,
      immediate: false,
      executor,
      chainId: config.chainId,
      queued: before.map((entry) => entry.op)
    })
    const admitted: Admitted | undefined = checked === undefined
      ? undefined
      : yield* compliance.admit(entryPoint, op, checked, replaced)
    const added = add(yield* Ref.get(state), { op, entryPoint, hash, ...validity, admitted }, {
      // SREP-040: a staked sender is not limited (UREP-010 limits unstaked ones).
      maxPerSender: admitted?.staked.account === true ? Number.POSITIVE_INFINITY : config.maxPerSender,
      bumpPercent: config.replacementBumpPercent
    })
    if (added instanceof RpcError) return yield* added
    yield* Ref.set(state, added)
    if (admitted !== undefined) yield* compliance.seen(entryPoint, op, replaced)
    if (added.bundling === "auto") yield* FiberSet.run(fibers, drain)
    return hash
  })

  const sendUserOperation = Effect.fnUntraced(function*(params: ReadonlyArray<unknown>, force: boolean) {
    const entryPoint = yield* entryPointOf(params[1])
    const op = yield* decode(params[0], entryPoint)
    const hash = hashOf(op, entryPoint, config.chainId)
    const bundling = (yield* Ref.get(state)).bundling
    if (bundling === "immediate" || force) {
      yield* sendNow(entryPoint, op, hash).pipe(
        Effect.tapError((error) =>
          Ref.update(state, (current) => withStatus(current, [[hash, { _tag: "rejected", reason: error.message }]]))
        )
      )
      return hash
    }
    return yield* enqueue(entryPoint, op, hash)
  })

  const status = Effect.fnUntraced(function*(hash: Hex) {
    const included = (yield* receipt(client, config.entryPoints, hash)) as
      | { readonly success: boolean; readonly receipt: { readonly transactionHash: Hex } }
      | null
    if (included !== null) {
      return { status: included.success ? "included" : "failed", transactionHash: included.receipt.transactionHash }
    }
    const known = (yield* Ref.get(state)).status.get(hash)
    if (known === undefined || known._tag === "submitted") return { status: "not_found", transactionHash: null }
    return { status: known._tag, transactionHash: null }
  })

  const gasPrice = Effect.map(pendingBlock(client), (pending) => {
    const tier = {
      maxFeePerGas: toHex(pending.baseFeePerGas * BigInt(2) + config.priorityFee),
      maxPriorityFeePerGas: toHex(config.priorityFee)
    }
    return { slow: tier, standard: tier, fast: tier }
  })

  // Expiry is lazy, on chain time: an op whose validUntil has passed leaves the mempool when it is next looked at.
  const dumpMempool = Effect.fnUntraced(function*(address?: Address | undefined) {
    const now = (yield* pendingBlock(client)).timestamp
    const expired = (yield* Ref.get(state)).entries.filter((entry) =>
      entry.validUntil !== BigInt(0) && entry.validUntil <= now
    )
    if (expired.length > 0) {
      yield* Ref.update(
        state,
        (current) =>
          remove(current, expired.map((entry) => [entry.hash, { _tag: "rejected", reason: "expired" }] as const))
      )
    }
    return (yield* Ref.get(state)).entries
      .filter((entry) => address === undefined || getAddress(entry.entryPoint.address) === getAddress(address))
      .sort((a, b) => a.arrival - b.arrival)
      .map((entry) => encode(entry.op))
  })

  // The mempool and its statuses; reputation stays (`debug_bundler_clearState` clears it too).
  const clear = Ref.update(
    state,
    (current) => ({ ...empty(current.bundling), arrivals: current.arrivals, reputation: current.reputation })
  )
  const clearState = Ref.update(state, (current) => ({ ...empty(current.bundling), arrivals: current.arrivals }))

  // Full validation without admission, whatever the mode: the report of `DevBundler.validate`.
  const validateOnly = Effect.fnUntraced(function*(raw: unknown, address: unknown) {
    const entryPoint = yield* entryPointOf(address)
    const op = yield* decode(raw, entryPoint)
    const stateOverride = yield* checkedDelegation(client, op, config.chainId)
    return (yield* checkValidation(client, entryPoint, op, yield* compliance.settings, { stateOverride })).report
  })

  const setBundling = (mode: Bundling) => Ref.update(state, (current) => ({ ...current, bundling: mode }))

  const handlers: Record<string, (params: ReadonlyArray<unknown>) => Effect.Effect<unknown, BundlerRpcError>> = {
    eth_chainId: () => Effect.succeed(toHex(config.chainId)),
    eth_supportedEntryPoints: () => Effect.succeed(config.entryPoints.map((entryPoint) => entryPoint.address)),
    eth_estimateUserOperationGas: Effect.fnUntraced(function*(params: ReadonlyArray<unknown>) {
      const entryPoint = yield* entryPointOf(params[1])
      const op = yield* decode(params[0], entryPoint, { estimating: true })
      const override = { ...(params[2] as Record<string, never> | undefined), ...delegationOverride(op) }
      const result = yield* estimate(client, entryPoint, op, {
        margin: config.margin,
        maxIterations: config.maxIterations,
        calldataFloor: config.calldataFloor,
        stateOverride: override
      })
      return {
        preVerificationGas: toHex(result.preVerificationGas),
        verificationGasLimit: toHex(result.verificationGasLimit),
        callGasLimit: toHex(result.callGasLimit),
        ...(result.paymasterVerificationGasLimit === undefined
          ? {}
          : {
            paymasterVerificationGasLimit: toHex(result.paymasterVerificationGasLimit),
            paymasterPostOpGasLimit: toHex(result.paymasterPostOpGasLimit!)
          })
      }
    }),
    eth_sendUserOperation: (params) => sendUserOperation(params, false),
    pimlico_sendUserOperationNow: (params) =>
      Effect.flatMap(sendUserOperation(params, true), (hash) => receipt(client, config.entryPoints, hash)),
    eth_getUserOperationReceipt: (params) => receipt(client, config.entryPoints, params[0] as Hex),
    eth_getUserOperationByHash: Effect.fnUntraced(function*(params: ReadonlyArray<unknown>) {
      const queued = (yield* Ref.get(state)).entries.find((entry) => entry.hash === params[0])
      return yield* byHash(client, config.entryPoints, params[0] as Hex, queued)
    }),
    pimlico_getUserOperationGasPrice: () => gasPrice,
    devnet_validateUserOperation: (params) => validateOnly(params[0], params[1]),
    pimlico_getUserOperationStatus: (params) => status(params[0] as Hex),
    debug_bundler_clearState: () => Effect.as(clearState, "ok"),
    debug_bundler_clearMempool: () => Effect.as(clear, "ok"),
    debug_bundler_dumpMempool: (params) => dumpMempool(params[0] as Address | undefined),
    debug_bundler_sendBundleNow: () => Effect.map(flush, (hashes) => hashes.at(-1) ?? null),
    debug_bundler_setBundlingMode: (params) =>
      params[0] === "auto" || params[0] === "manual" || params[0] === "immediate"
        ? Effect.as(setBundling(params[0]), "ok")
        : Effect.fail(invalidParams(`unknown bundling mode ${String(params[0])}`)),
    ...compliance.handlers,
    debug_bundler_sendUserOperationSkipValidation: Effect.fnUntraced(function*(params: ReadonlyArray<unknown>) {
      const entryPoint = yield* entryPointOf(params[1])
      const op = yield* decode(params[0], entryPoint)
      const hash = hashOf(op, entryPoint, config.chainId)
      const added = add(yield* Ref.get(state), {
        op,
        entryPoint,
        hash,
        validAfter: BigInt(0),
        validUntil: BigInt(0)
      }, { maxPerSender: Number.POSITIVE_INFINITY, bumpPercent: config.replacementBumpPercent })
      if (added instanceof RpcError) return yield* added
      yield* Ref.set(state, added)
      return hash
    }),
    debug_bundler_addUserOps: Effect.fnUntraced(function*(params: ReadonlyArray<unknown>) {
      const entryPoint = yield* entryPointOf(params[1])
      for (const raw of (params[0] as ReadonlyArray<unknown>) ?? []) {
        const op = yield* decode(raw, entryPoint)
        const hash = hashOf(op, entryPoint, config.chainId)
        const added = add(yield* Ref.get(state), {
          op,
          entryPoint,
          hash,
          validAfter: BigInt(0),
          validUntil: BigInt(0)
        }, {
          maxPerSender: Number.POSITIVE_INFINITY,
          bumpPercent: 0
        })
        if (added instanceof RpcError) return yield* added
        yield* Ref.set(state, added)
      }
      return "ok"
    })
  }

  const handle = (method: string, params: ReadonlyArray<unknown>) => {
    const handler = handlers[method]
    if (handler === undefined) {
      return Effect.fail(new RpcError({ code: codes.methodNotFound, message: `method ${method} is not supported` }))
    }
    return Effect.suspend(() => handler(params))
  }

  const participant: Isolation.Participant = {
    identifier: `bundler/${config.chain}`,
    kind: "bundler",
    chains: [config.chain],
    snapshot: Ref.get(state).pipe(Effect.mapError(() => isolationFailed("Snapshot", "unreachable"))),
    revert: (token) => Ref.set(state, token as State),
    quiesce: Effect.asVoid(
      Effect.acquireRelease(pause.take(pausePermits), () => pause.release(pausePermits))
    )
  }

  return {
    handle,
    flush,
    setBundling,
    dumpMempool,
    validate: validateOnly,
    clear,
    participant
  } satisfies Engine
})
