/**
 * Validating a user operation before it is queued or sent: `entrypoint` runs the EntryPoint's own validation and
 * checks signatures and time ranges against chain time; `off` skips it. Both then run the real `handleOps` in an
 * `eth_call`, at the real fees, which catches what only execution shows (prefund at real fees, AA95).
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import { type Address, type Client, concat, type Hex, numberToHex } from "viem"

import { handleOps, type Operation } from "./codec.ts"
import type { EntryPoint } from "./entryPoints.ts"
import { type BundlerRpcError, BundlerRpcError as RpcError, codes, failedOp, internal } from "./errors.ts"
import { attempt, request } from "./node.ts"
import { decodeFailedOp, simulateValidation, type StateOverride } from "./simulation.ts"

/**
 * How much validation a bundler does: the EntryPoint's (`entrypoint`), none (`off`), or ERC-7562's rules (`full`,
 * not yet).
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
 * The chain's pending block: the time and base fee the next bundle will see.
 *
 * @internal
 */
export const pendingBlock = (client: Client) =>
  Effect.map(
    request<{ readonly timestamp: Hex; readonly baseFeePerGas?: Hex; readonly gasLimit: Hex }>(
      client,
      "eth_getBlockByNumber",
      ["pending", false]
    ),
    (block) => ({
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
    readonly immediate: boolean
    readonly executor: Address
    readonly queued?: ReadonlyArray<Operation> | undefined
  }
): Effect.Effect<Validity, BundlerRpcError> =>
  Effect.gen(function*() {
    if (options.mode === "full") {
      return yield* new RpcError({
        code: codes.invalidParams,
        message: "validation \"full\" (ERC-7562) is not supported yet"
      })
    }
    const stateOverride = delegationOverride(op)
    let validity: Validity = { validAfter: BigInt(0), validUntil: BigInt(0) }
    if (options.mode === "entrypoint") {
      const result = yield* simulateValidation(client, entryPoint, op, { queued: options.queued, stateOverride })
      if (result.accountSigFailed) return yield* failedOp("AA24 signature error")
      if (result.paymasterSigFailed) return yield* failedOp("AA34 signature error")
      if (result.aggregator !== undefined) {
        return yield* new RpcError({
          code: codes.unsupportedAggregator,
          message: `aggregator ${result.aggregator} is not supported`
        })
      }
      validity = { validAfter: result.validAfter, validUntil: result.validUntil }
      if (options.immediate) {
        const pending = yield* pendingBlock(client)
        if (
          validity.validAfter > pending.timestamp ||
          (validity.validUntil !== BigInt(0) && validity.validUntil < pending.timestamp)
        ) {
          return yield* failedOp("AA22 expired or not due")
        }
      }
    }
    // Queued predecessors are not on chain yet: only the first op of a sequence can be checked by execution.
    if ((options.queued ?? []).length === 0) {
      const outcome = yield* attempt(client, "eth_call", [
        {
          from: options.executor,
          to: entryPoint.address,
          data: handleOps([op], entryPoint, options.executor),
          gas: numberToHex(30_000_000)
        },
        "latest",
        stateOverride ?? {}
      ])
      if (outcome.status === "reverted") {
        return yield* (decodeFailedOp(entryPoint, outcome.data) ??
          internal(`handleOps reverted: ${outcome.message}`, outcome.data))
      }
    }
    return validity
  })
