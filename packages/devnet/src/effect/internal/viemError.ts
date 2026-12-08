/**
 * @since 0.0.1
 */
import * as Predicate from "effect/Predicate"

import * as DevnetError from "../DevnetError.ts"
import * as Redaction from "../Redaction.ts"

/**
 * The fields of viem's `BaseError` that the mapping reads.
 *
 * @internal
 */
export interface ViemError extends Error {
  readonly shortMessage: string
  readonly details?: string | undefined
  readonly walk: (fn?: (error: unknown) => boolean) => unknown
}

/**
 * Checks for a viem error by shape, not `instanceof`, so errors from a second copy of viem map too.
 *
 * @internal
 */
export const isViemError = (u: unknown): u is ViemError =>
  u instanceof Error && Predicate.hasProperty(u, "shortMessage") && Predicate.isString(u.shortMessage)
  && Predicate.hasProperty(u, "walk") && Predicate.isFunction(u.walk)

const causes = (error: unknown): ReadonlyArray<Record<string, unknown>> => {
  const chain: Array<Record<string, unknown>> = []
  let current: unknown = error
  while (Predicate.isObject(current) && chain.length < 32) {
    chain.push(current as Record<string, unknown>)
    current = (current as { readonly cause?: unknown }).cause
  }
  return chain
}

const named = (chain: ReadonlyArray<Record<string, unknown>>, names: ReadonlyArray<string>) =>
  chain.find((error) => Predicate.isString(error["name"]) && names.includes(error["name"]))

const optionalString = (value: unknown): string | undefined => Predicate.isString(value) ? value : undefined

const reverts = [
  "TransactionRevertedError",
  "ContractFunctionRevertedError",
  "TransactionReceiptRevertedError",
  "ExecutionRevertedError"
]

const rejections = {
  InsufficientFundsError: "InsufficientFunds",
  NonceTooLowError: "NonceTooLow",
  NonceTooHighError: "NonceTooHigh",
  IntrinsicGasTooLowError: "IntrinsicGasTooLow",
  FeeCapTooLowError: "FeeCapTooLow"
} as const

const transports = [
  "ClientClosedError",
  "HttpRequestError",
  "TimeoutError",
  "WebSocketRequestError",
  "SocketClosedError"
]

const contractReverted = (
  chain: ReadonlyArray<Record<string, unknown>>,
  revert: Record<string, unknown>,
  cause: ViemError
) => {
  const call = named(chain, ["ContractFunctionExecutionError"])
  const frame = revert["frame"] as Record<string, unknown> | undefined
  const decoded = revert["data"] as { readonly errorName?: unknown; readonly args?: unknown } | undefined
  return new DevnetError.ContractReverted({
    address: optionalString(frame?.["to"]) ?? optionalString(call?.["contractAddress"]),
    label: optionalString(frame?.["label"]),
    functionName: optionalString(frame?.["functionName"]) ?? optionalString(call?.["functionName"]),
    errorName: optionalString(frame?.["errorName"]) ?? optionalString(decoded?.errorName),
    args: (frame?.["args"] ?? decoded?.args) as ReadonlyArray<unknown> | undefined,
    reason: optionalString(frame?.["reason"]) ?? optionalString(revert["reason"]) ?? optionalString(revert["details"]),
    data: optionalString(frame?.["data"]) ?? optionalString(revert["raw"]),
    cause
  })
}

/**
 * Turns a viem error into the reason of a `DevnetError`, by walking its `cause` chain by name: a revert anywhere wins,
 * then a node's rejection of the transaction, then a devnet action error, then a transport failure, then a JSON-RPC
 * error code.
 *
 * @internal
 */
export const toReason = (error: ViemError, method: string): DevnetError.Reason => {
  const chain = causes(error)
  const revert = named(chain, reverts)
  if (revert !== undefined) return contractReverted(chain, revert, error)

  const rejection = named(chain, Object.keys(rejections))
  if (rejection !== undefined) {
    return new DevnetError.TransactionRejected({
      kind: rejections[rejection["name"] as keyof typeof rejections],
      description: optionalString(rejection["shortMessage"]) ?? error.shortMessage,
      cause: error
    })
  }

  const funding = named(chain, ["FundingFailedError"])
  if (funding !== undefined) {
    return new DevnetError.FundingFailed({
      token: String(funding["token"]),
      holder: String(funding["holder"]),
      tried: (funding["tried"] as ReadonlyArray<string> | undefined) ?? [],
      cause: error
    })
  }

  const interop = named(chain, ["InvalidInteropMessageError"])
  if (interop !== undefined) {
    return new DevnetError.InvalidMessage({
      route: "interop",
      messageId: String(interop["messageHash"]),
      check: interop["check"] as DevnetError.InvalidMessage["check"],
      detail: optionalString(interop["details"]) ?? error.shortMessage
    })
  }

  const engine = named(chain, ["EngineUnsupportedError"])
  if (engine !== undefined) {
    return new DevnetError.Unsupported({ capability: String(engine["method"]), engine: String(engine["engine"]) })
  }

  // devnet's own action errors explain their cause (a sync send that timed out because nothing mines), so they win
  // over the transport and RPC errors inside them.
  const action = named(chain, ["DevnetActionError"])
  if (action !== undefined) {
    return new DevnetError.ViemFailed({
      errorName: "DevnetActionError",
      description: optionalString(action["shortMessage"]) ?? error.shortMessage,
      cause: error
    })
  }

  const transport = named(chain, transports)
  if (transport !== undefined) {
    const url = optionalString(transport["url"])
    return new DevnetError.TransportFailed({
      host: url === undefined ? optionalString(transport["chain"]) ?? "node" : Redaction.url(url),
      description: Redaction.text(Redaction.empty, optionalString(transport["shortMessage"]) ?? error.shortMessage),
      cause: error
    })
  }

  const rpc = chain.find((cause) => Predicate.isNumber(cause["code"]))
  if (rpc !== undefined) {
    return new DevnetError.RpcFailed({
      method,
      code: rpc["code"] as number,
      description: optionalString(rpc["details"]) ?? optionalString(rpc["shortMessage"]) ?? error.shortMessage,
      cause: error
    })
  }

  return new DevnetError.ViemFailed({ errorName: error.name, description: error.shortMessage, cause: error })
}
