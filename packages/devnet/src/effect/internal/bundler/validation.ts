/**
 * Validating a user operation before it is queued or sent: `entrypoint` runs the EntryPoint's own validation and
 * checks signatures and time ranges against chain time; `full` traces that validation and applies ERC-7562's rules
 * too; `off` skips it. All then run the real `handleOps` in an `eth_call`, at the real fees, which catches what only
 * execution shows (prefund at real fees, AA95).
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import { type Address, type Client, concat, getAddress, type Hex, numberToHex } from "viem"
import { recoverAuthorizationAddress } from "viem/utils"

import { type Aggregation, bundleCalldata, recoverAggregated, userOpSignature } from "./aggregation.ts"
import type { Operation } from "./codec.ts"
import type { EntryPoint } from "./entryPoints.ts"
import { type Checked, checkValidation, type Compliance } from "./erc7562/check.ts"
import {
  type BundlerRpcError,
  BundlerRpcError as RpcError,
  codes,
  failedOp,
  internal,
  invalidParams
} from "./errors.ts"
import { minimumPreVerificationGas } from "./estimation.ts"
import { attempt, request } from "./node.ts"
import { decodeFailedOp, simulateValidation, type StateOverride, type ValidationResult } from "./simulation.ts"

/**
 * How much validation a bundler does: the EntryPoint's (`entrypoint`), none (`off`), or the EntryPoint's with
 * ERC-7562's rules (`full`).
 *
 * @internal
 */
export type Validation = "entrypoint" | "off" | "full"

/**
 * The time range an op is valid in, as validation found it (`validUntil` 0 means no end).
 *
 * @internal
 */
export interface Validity {
  readonly validAfter: bigint
  readonly validUntil: bigint
}

/**
 * The state override for a 7702 op: its sender's code is the delegation designator, so simulations run the delegate.
 *
 * @internal
 */
export const delegationOverride = (op: Operation): StateOverride | undefined =>
  op.authorization === undefined
    ? undefined
    : { [op.sender]: { code: concat(["0xef0100", op.authorization.address]) } }

/**
 * The delegation override of a 7702 op whose authorization the chain will accept. One not signed by the sender, or for
 * another chain, is refused (`-32602`); one at a nonce other than the sender's next gives no override, so simulation
 * shows what the EntryPoint does with an undelegated sender.
 *
 * @internal
 */
export const checkedDelegation = Effect.fnUntraced(function*(client: Client, op: Operation, chainId: number) {
  const authorization = op.authorization
  if (authorization === undefined) return undefined
  const signer = yield* Effect.tryPromise({
    try: () => recoverAuthorizationAddress({ authorization } as never),
    catch: () => invalidParams("eip7702Auth has no valid signature")
  }).pipe(Effect.orElseSucceed(() => undefined))
  if (signer === undefined || getAddress(signer) !== getAddress(op.sender)) {
    return yield* invalidParams(`eip7702Auth is not signed by the sender ${op.sender}`)
  }
  if (authorization.chainId !== 0 && authorization.chainId !== chainId) {
    return yield* invalidParams(`eip7702Auth chainId ${authorization.chainId} is not this chain's (${chainId})`)
  }
  const nonce = BigInt(yield* request<Hex>(client, "eth_getTransactionCount", [op.sender, "pending"]))
  return BigInt(authorization.nonce) === nonce ? delegationOverride(op) : undefined
})

/**
 * The chain's pending block: the time and base fee the next bundle will see.
 *
 * @internal
 */
export const pendingBlock = (client: Client) =>
  Effect.map(
    request<{ readonly number: Hex; readonly timestamp: Hex; readonly baseFeePerGas?: Hex; readonly gasLimit: Hex }>(
      client,
      "eth_getBlockByNumber",
      ["pending", false]
    ),
    (block) => ({
      number: BigInt(block.number),
      timestamp: BigInt(block.timestamp),
      baseFeePerGas: BigInt(block.baseFeePerGas ?? "0x0"),
      gasLimit: BigInt(block.gasLimit)
    })
  )

/**
 * Validates `op`; `immediate` refuses a time range that does not include the pending block (a queued op may wait for
 * its `validAfter` instead).
 *
 * @internal
 */
export const validate = (
  client: Client,
  entryPoint: EntryPoint,
  op: Operation,
  options: {
    readonly mode: Validation
    readonly compliance: Compliance
    readonly immediate: boolean
    readonly executor: Address
    readonly chainId: number
    readonly queued?: ReadonlyArray<Operation> | undefined
  }
): Effect.Effect<
  Validity & { readonly checked?: Checked | undefined; readonly aggregation?: Aggregation | undefined },
  BundlerRpcError
> =>
  Effect.gen(function*() {
    const stateOverride = yield* checkedDelegation(client, op, options.chainId)
    let validity: Validity = { validAfter: BigInt(0), validUntil: BigInt(0) }
    let checked: Checked | undefined
    let aggregation: Aggregation | undefined
    if (options.mode !== "off") {
      // `full` traces the same simulation; the first broken rule is the answer.
      const simulate = (time?: bigint): Effect.Effect<ValidationResult, BundlerRpcError> =>
        options.mode === "full"
          ? Effect.flatMap(
            checkValidation(client, entryPoint, op, options.compliance, {
              queued: options.queued,
              stateOverride,
              time
            }),
            (found) => {
              if (found.violations.length > 0) {
                const [first] = found.violations
                return Effect.fail(new RpcError({ code: first!.code, message: first!.message }))
              }
              // LIM-070: the op pays for its calldata and its share of the bundle's overhead.
              const least = minimumPreVerificationGas(op, entryPoint, options.compliance)
              if (op.preVerificationGas < least) {
                return Effect.fail(
                  invalidParams(
                    `preVerificationGas ${op.preVerificationGas} is below ${least}, what its calldata costs (LIM-070)`
                  )
                )
              }
              checked = found
              return Effect.succeed(found.result)
            }
          )
          : simulateValidation(client, entryPoint, op, { queued: options.queued, stateOverride, time }).pipe(
            recoverAggregated(client, entryPoint, op, stateOverride)
          )
      // Some EntryPoint simulations refuse an op outside its window (AA22/AA32): a queued op may wait for it, so
      // its window is read at a time far ahead instead, and checked below.
      const result = options.immediate
        ? yield* simulate()
        : yield* simulate().pipe(
          Effect.catchIf(
            (error) => error.code === codes.outOfTimeRange,
            () =>
              Effect.flatMap(
                pendingBlock(client),
                (pending) => simulate(pending.timestamp + BigInt(10) * BigInt(365 * 86_400))
              )
          )
        )
      if (result.accountSigFailed) return yield* failedOp("AA24 signature error")
      if (result.paymasterSigFailed) return yield* failedOp("AA34 signature error")
      // An aggregated op carries the signature its aggregator gives it (traced as its phase in full mode).
      if (result.aggregator !== undefined) {
        aggregation = checked?.aggregation ??
          {
            aggregator: result.aggregator,
            signature: yield* userOpSignature(client, entryPoint, result.aggregator, op)
          }
      }
      validity = { validAfter: result.validAfter, validUntil: result.validUntil }
      const pending = yield* pendingBlock(client)
      const due = validity.validAfter <= pending.timestamp &&
        (validity.validUntil === BigInt(0) || validity.validUntil >= pending.timestamp)
      const expired = validity.validUntil !== BigInt(0) && validity.validUntil < pending.timestamp
      if (!due) {
        if (options.immediate || expired) return yield* failedOp("AA22 expired or not due")
        // A queued op waits for its window; its execution is checked when a bundle is built.
        return { ...validity, checked, aggregation }
      }
    }
    // Queued predecessors are not on chain yet: only the first op of a sequence can be checked by execution.
    if ((options.queued ?? []).length === 0) {
      const { data } = yield* bundleCalldata(client, entryPoint, [{ op, aggregation }], options.executor)
      const outcome = yield* attempt(client, "eth_call", [
        { from: options.executor, to: entryPoint.address, data, gas: numberToHex(30_000_000) },
        "latest",
        stateOverride ?? {}
      ])
      if (outcome.status === "reverted") {
        return yield* (decodeFailedOp(entryPoint, outcome.data) ??
          internal(`handleOps reverted: ${outcome.message}`, outcome.data))
      }
    }
    return { ...validity, checked, aggregation }
  })
