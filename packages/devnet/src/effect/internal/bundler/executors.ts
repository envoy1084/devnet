/**
 * The accounts that send bundles: a few derived keys per EntryPoint, funded without transactions, used one bundle at
 * a time each.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Semaphore from "effect/Semaphore"
import { type Client, type Hash, type Hex, keccak256, numberToHex, type SignedAuthorization, toHex } from "viem"
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts"

import { send } from "../../../viem/actions/send.ts"
import { handleOps, type Operation } from "./codec.ts"
import type { EntryPoint, Version } from "./entryPoints.ts"
import { type BundlerRpcError, internal } from "./errors.ts"
import { calldataCost } from "./estimation.ts"
import { request } from "./node.ts"
import { pendingBlock } from "./validation.ts"

const funding = BigInt(10) ** BigInt(21)
const lowWater = BigInt(10) ** BigInt(18)

/**
 * The executor keys of an EntryPoint version: `keccak256("devnet/bundler/executor/<version>/<index>")`.
 *
 * @internal
 */
export const executorKeys = (version: Version, count: number): ReadonlyArray<PrivateKeyAccount> =>
  Array.from(
    { length: count },
    (_, index) => privateKeyToAccount(keccak256(toHex(`devnet/bundler/executor/${version}/${index}`)))
  )

/**
 * A pool of executors: a bundle takes any free one; each sends one bundle at a time.
 *
 * @internal
 */
export interface Pool {
  readonly accounts: ReadonlyArray<PrivateKeyAccount>
  readonly withExecutor: <A, E, R>(f: (executor: PrivateKeyAccount) => Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
}

/** @internal */
export const makePool = (accounts: ReadonlyArray<PrivateKeyAccount>): Effect.Effect<Pool> =>
  Effect.gen(function*() {
    const permits = yield* Semaphore.make(accounts.length)
    const free = [...accounts]
    return {
      accounts,
      withExecutor: (f) =>
        permits.withPermits(1)(
          Effect.acquireUseRelease(
            Effect.sync(() => free.pop()!),
            f,
            (executor) => Effect.sync(() => free.push(executor))
          )
        )
    }
  })

/**
 * Funds an executor without a transaction when its balance is below 1 ether.
 *
 * @internal
 */
export const topUp = (client: Client, executor: PrivateKeyAccount): Effect.Effect<void, BundlerRpcError> =>
  Effect.gen(function*() {
    const balance = BigInt(yield* request<Hex>(client, "eth_getBalance", [executor.address, "latest"]))
    if (balance < lowWater) yield* request(client, "anvil_setBalance", [executor.address, numberToHex(funding)])
  })

/**
 * The gas a bundle gets: the sum of its ops' limits (v0.6 counts verification twice), 10 % and 100,000 more, at least EIP-7623's floor for its
 * calldata, at most the block's gas limit. Computed, not estimated: `eth_estimateGas` falls short for code whose path
 * depends on the gas left.
 *
 * @internal
 */
export const bundleGas = (
  ops: ReadonlyArray<Operation>,
  calldata: Hex,
  blockGasLimit: bigint,
  version: Version
): bigint => {
  let total = BigInt(0)
  for (const op of ops) {
    total += op.verificationGasLimit + op.callGasLimit + op.preVerificationGas
    // v0.6 checks, after validation, that the inner call still gets callGasLimit + verificationGasLimit.
    if (version === "0.6") total += op.verificationGasLimit
    total += (op.paymasterVerificationGasLimit ?? BigInt(0)) + (op.paymasterPostOpGasLimit ?? BigInt(0))
  }
  total = total + total / BigInt(10) + BigInt(100_000)
  const floor = BigInt(21_000) + BigInt(10) * calldataCost(calldata).tokens
  if (total < floor) total = floor
  return total > blockGasLimit ? blockGasLimit : total
}

/**
 * Sends `handleOps(ops)` from `executor` and waits for its receipt (a sync send: the node assigns the nonce, so
 * nothing goes stale after a revert). 7702 ops' authorizations ride in the transaction's authorization list.
 *
 * @internal
 */
export const sendBundle = (
  client: Client,
  entryPoint: EntryPoint,
  executor: PrivateKeyAccount,
  ops: ReadonlyArray<Operation>,
  calldata?: Hex | undefined
): Effect.Effect<{ readonly hash: Hash; readonly success: boolean }, BundlerRpcError> =>
  Effect.gen(function*() {
    yield* topUp(client, executor)
    const pending = yield* pendingBlock(client)
    const data = calldata ?? handleOps(ops, entryPoint, executor.address)
    const authorizationList = ops.flatMap((
      op
    ) => (op.authorization === undefined ? [] : [op.authorization as SignedAuthorization]))
    const sent = yield* Effect.tryPromise({
      try: () =>
        send(client, {
          account: executor,
          to: entryPoint.address,
          data,
          gas: bundleGas(ops, data, pending.gasLimit, entryPoint.version),
          maxFeePerGas: pending.baseFeePerGas * BigInt(2) + BigInt(1),
          maxPriorityFeePerGas: BigInt(0),
          ...(authorizationList.length === 0 ? {} : { authorizationList, type: "eip7702" })
        } as never),
      catch: (error) =>
        internal(`the bundle transaction failed: ${error instanceof Error ? error.message : String(error)}`)
    })
    return { hash: sent.hash, success: sent.receipt.status === "success" }
  })
