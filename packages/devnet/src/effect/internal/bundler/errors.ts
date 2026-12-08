/**
 * The dev bundler's JSON-RPC errors: ERC-7769 codes, with the EntryPoint's reason as the message, so viem's
 * `getBundlerError` gives its typed errors.
 *
 * @since 0.0.1
 */
import * as Data from "effect/Data"

import * as DevnetError from "../../DevnetError.ts"

/**
 * ERC-7769's error codes, and JSON-RPC's own.
 *
 * @internal
 */
export const codes = {
  invalidParams: -32602,
  methodNotFound: -32601,
  internal: -32603,
  rejectedByEntryPoint: -32500,
  rejectedByPaymaster: -32501,
  opcodeValidation: -32502,
  outOfTimeRange: -32503,
  reputation: -32504,
  insufficientStake: -32505,
  unsupportedAggregator: -32506,
  signatureFailed: -32507,
  paymasterDeposit: -32508,
  executionReverted: -32521
} as const

/**
 * A JSON-RPC error the bundler answers with.
 *
 * @internal
 */
export class BundlerRpcError extends Data.TaggedError("BundlerRpcError")<{
  readonly code: number
  readonly message: string
  readonly data?: unknown
}> {}

/**
 * The code of an EntryPoint `AAxx` reason: time ranges `-32503`, signatures `-32507`, other paymaster reasons
 * `-32501`, everything else `-32500`.
 *
 * @internal
 */
export const codeOf = (reason: string): number => {
  const code = /AA(\d\d)/.exec(reason)?.[1]
  if (code === "22" || code === "32") return codes.outOfTimeRange
  if (code === "24" || code === "34") return codes.signatureFailed
  if (code !== undefined && code.startsWith("3")) return codes.rejectedByPaymaster
  return codes.rejectedByEntryPoint
}

/**
 * The error of an EntryPoint `FailedOp` (or `FailedOpWithRevert`, whose inner revert data becomes `data`).
 *
 * @internal
 */
export const failedOp = (reason: string, inner?: string | undefined): BundlerRpcError =>
  new BundlerRpcError({
    code: codeOf(reason),
    message: reason,
    ...(inner === undefined ? {} : { data: inner })
  })

/** @internal */
export const invalidParams = (message: string): BundlerRpcError =>
  new BundlerRpcError({ code: codes.invalidParams, message })

/** @internal */
export const internal = (message: string, data?: unknown): BundlerRpcError =>
  new BundlerRpcError({ code: codes.internal, message, ...(data === undefined ? {} : { data }) })

/**
 * The `DevnetError` the Effect API fails with for a bundler error.
 *
 * @internal
 */
export const toDevnetError = (
  error: BundlerRpcError,
  method: string,
  context?: { readonly entryPoint?: string | undefined; readonly userOpHash?: string | undefined }
): DevnetError.DevnetError =>
  new DevnetError.DevnetError({
    module: "DevBundler",
    method,
    reason: new DevnetError.UserOperationFailed({
      code: error.code,
      reason: error.message,
      ...(typeof error.data === "string" ? { data: error.data } : {}),
      ...(context?.entryPoint === undefined ? {} : { entryPoint: context.entryPoint }),
      ...(context?.userOpHash === undefined ? {} : { userOpHash: context.userOpHash })
    })
  })
