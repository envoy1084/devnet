/**
 * Decoding reverts and logs offline, with the names and ABIs the chain's registry knows: deploys, module contracts,
 * labels. A public signature database is asked only when a lookup is passed.
 *
 * @stability unstable
 * @since 0.0.1
 */
import {
  type Abi,
  type AbiItem,
  type Address,
  type Client,
  decodeErrorResult,
  decodeEventLog,
  type Hex,
  type Log,
  parseAbi,
  parseAbiItem,
  slice
} from "viem"
import { formatAbiItem } from "viem/utils"

import { type AbiRegistry, getAbiRegistry } from "./registry.ts"
import type { SignatureLookup } from "./signatures.ts"

/**
 * A decoded revert: a custom error (and where its ABI came from), `Error(string)`'s reason, a panic, data nothing
 * decodes, or no data at all.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type DecodedRevert =
  | {
    readonly kind: "custom"
    readonly errorName: string
    readonly args: ReadonlyArray<unknown>
    readonly selector: Hex
    readonly signature: string
    /** The label of the contract whose ABI declares the error, when the registry has it. */
    readonly contract?: string | undefined
    readonly source: "registry" | "abis" | "well-known" | "lookup"
  }
  | { readonly kind: "reason"; readonly reason: string }
  | { readonly kind: "panic"; readonly code: bigint; readonly description: string }
  | { readonly kind: "unknown"; readonly data: Hex }
  | { readonly kind: "empty" }

/**
 * Errors of widely used contracts, tried after the registry and the ABIs passed: OpenZeppelin v5's ERC-20, ERC-721,
 * ERC-1155, Ownable, AccessControl, SafeERC20, Address, ReentrancyGuard and Pausable errors, Solady's common errors,
 * and the ERC-4337 EntryPoint's.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const wellKnownErrorsAbi: Abi = parseAbi([
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error ERC20InvalidSender(address sender)",
  "error ERC20InvalidReceiver(address receiver)",
  "error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)",
  "error ERC20InvalidApprover(address approver)",
  "error ERC20InvalidSpender(address spender)",
  "error ERC721InvalidOwner(address owner)",
  "error ERC721NonexistentToken(uint256 tokenId)",
  "error ERC721IncorrectOwner(address sender, uint256 tokenId, address owner)",
  "error ERC721InvalidSender(address sender)",
  "error ERC721InvalidReceiver(address receiver)",
  "error ERC721InsufficientApproval(address operator, uint256 tokenId)",
  "error ERC721InvalidApprover(address approver)",
  "error ERC721InvalidOperator(address operator)",
  "error ERC1155InsufficientBalance(address sender, uint256 balance, uint256 needed, uint256 tokenId)",
  "error ERC1155InvalidSender(address sender)",
  "error ERC1155InvalidReceiver(address receiver)",
  "error ERC1155MissingApprovalForAll(address operator, address owner)",
  "error ERC1155InvalidApprover(address approver)",
  "error ERC1155InvalidOperator(address operator)",
  "error ERC1155InvalidArrayLength(uint256 idsLength, uint256 valuesLength)",
  "error OwnableUnauthorizedAccount(address account)",
  "error OwnableInvalidOwner(address owner)",
  "error AccessControlUnauthorizedAccount(address account, bytes32 neededRole)",
  "error AccessControlBadConfirmation()",
  "error SafeERC20FailedOperation(address token)",
  "error SafeERC20FailedDecreaseAllowance(address spender, uint256 currentAllowance, uint256 requestedDecrease)",
  "error AddressEmptyCode(address target)",
  "error FailedCall()",
  "error InsufficientBalance(uint256 balance, uint256 needed)",
  "error ReentrancyGuardReentrantCall()",
  "error EnforcedPause()",
  "error ExpectedPause()",
  "error Unauthorized()",
  "error InsufficientBalance()",
  "error InsufficientAllowance()",
  "error TransferFailed()",
  "error TransferFromFailed()",
  "error ApproveFailed()",
  "error FailedOp(uint256 opIndex, string reason)",
  "error FailedOpWithRevert(uint256 opIndex, string reason, bytes inner)",
  "error SignatureValidationFailed(address aggregator)",
  "error PostOpReverted(bytes returnData)"
])

/**
 * What Solidity's panic codes mean.
 *
 * @internal
 */
export const panicDescriptions: Readonly<Record<number, string>> = {
  0x00: "generic compiler panic",
  0x01: "assertion failed",
  0x11: "arithmetic underflow or overflow",
  0x12: "division or modulo by zero",
  0x21: "invalid enum value",
  0x22: "invalid storage byte array encoding",
  0x31: "pop on an empty array",
  0x32: "array index out of bounds",
  0x41: "out of memory",
  0x51: "call to a zero-initialized function"
}

const isHex = (value: unknown): value is Hex => typeof value === "string" && /^0x[0-9a-fA-F]*$/.test(value)

const tryDecode = <A>(decode: () => A): A | undefined => {
  try {
    return decode()
  } catch {
    return undefined
  }
}

/**
 * The revert data in an error's cause chain: the first hex `data` on an RPC error (also `data.data`), a viem
 * `ContractFunctionRevertedError`'s `raw`, a decoded `frame`'s data, a trace attached by `traceOnFailure`, or a
 * `DevnetError`'s reason. A hex string is its own data.
 *
 * @stability unstable
 * @category utils
 * @since 0.0.1
 */
export const getRevertData = (error: unknown): Hex | undefined => {
  if (isHex(error)) return error
  const seen = new Set<unknown>()
  for (let current = error; typeof current === "object" && current !== null && !seen.has(current);) {
    seen.add(current)
    const value = current as {
      readonly data?: unknown
      readonly raw?: unknown
      readonly frame?: { readonly data?: unknown }
      readonly cause?: unknown
    }
    if (isHex(value.raw)) return value.raw
    if (isHex(value.data)) return value.data
    if (typeof value.data === "object" && value.data !== null && isHex((value.data as { data?: unknown }).data)) {
      return (value.data as { data: Hex }).data
    }
    if (isHex(value.frame?.data)) return value.frame.data
    const trace = traceOf(current)
    if (trace !== undefined && isHex(trace.output)) return trace.output
    // A DevnetError keeps the revert on its reason (ContractReverted's `data`), and the viem error under it.
    const reason = (current as { readonly reason?: unknown }).reason
    if (typeof reason === "object" && reason !== null) {
      const found = getRevertData(reason)
      if (found !== undefined) return found
    }
    current = value.cause
  }
  return undefined
}

/** The symbol `traceOnFailure` stores a failing request's trace under. */
const traceKey = Symbol.for("devnet/viem/trace")

/** @internal */
export const traceOf = (error: unknown): { readonly output?: unknown } | undefined =>
  typeof error === "object" && error !== null
    ? (error as { readonly [traceKey]?: { readonly output?: unknown } })[traceKey]
    : undefined

/** @internal */
export const attachTrace = (error: object, trace: unknown): void => {
  Object.defineProperty(error, traceKey, { value: trace, enumerable: false, configurable: true })
}

interface DecodeParameters {
  /** Supplies the ABI registry of a devnet transport. */
  readonly client?: Client | undefined
  /** The registry itself, when there is no client. */
  readonly registry?: AbiRegistry | undefined
  /** The reverting contract, when known: its registered ABI is tried first. */
  readonly address?: Address | undefined
  readonly abis?: ReadonlyArray<Abi> | undefined
}

const custom = (
  data: Hex,
  abi: Abi,
  source: "registry" | "abis" | "well-known" | "lookup",
  contract: string | undefined
): Extract<DecodedRevert, { readonly kind: "custom" }> | undefined => {
  const decoded = tryDecode(() => decodeErrorResult({ abi, data }))
  if (decoded === undefined || decoded.errorName === "Error" || decoded.errorName === "Panic") return undefined
  return {
    kind: "custom",
    errorName: decoded.errorName,
    args: decoded.args ?? [],
    selector: slice(data, 0, 4),
    signature: formatAbiItem(decoded.abiItem as AbiItem),
    contract,
    source
  }
}

// The label of a registered contract whose ABI declares an error with this selector.
const declaringLabel = (registry: AbiRegistry, data: Hex) =>
  registry.entries().find((entry) =>
    entry.abi !== undefined && custom(data, entry.abi, "registry", undefined) !== undefined
  )?.label

/**
 * Decodes revert data without the network: `Error(string)`, `Panic(uint256)`, then custom errors from the registry
 * (the reverting address's ABI first, then every registered error), the ABIs passed, and `wellKnownErrorsAbi`.
 *
 * **Example** (A require reason and a panic)
 *
 * ```ts import.meta.vitest
 * import { decodeRevertData } from "devnet/viem"
 *
 * const reason = decodeRevertData(
 *   "0x08c379a00000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000000c4572726f72733a206e6f70650000000000000000000000000000000000000000"
 * )
 * reason // => { kind: "reason", reason: "Errors: nope" }
 * const panic = decodeRevertData("0x4e487b710000000000000000000000000000000000000000000000000000000000000012")
 * panic // => { kind: "panic", code: 18n, description: "division or modulo by zero" }
 * ```
 *
 * @stability unstable
 * @category utils
 * @since 0.0.1
 */
export const decodeRevertData = (data: Hex, parameters?: DecodeParameters): DecodedRevert => {
  if (data === "0x") return { kind: "empty" }
  const builtIn = tryDecode(() => decodeErrorResult({ abi: [], data }))
  if (builtIn?.errorName === "Error") return { kind: "reason", reason: String(builtIn.args?.[0]) }
  if (builtIn?.errorName === "Panic") {
    const code = BigInt(builtIn.args?.[0] as bigint)
    return { kind: "panic", code, description: panicDescriptions[Number(code)] ?? `panic 0x${code.toString(16)}` }
  }
  const registry = parameters?.registry ??
    (parameters?.client === undefined ? undefined : getAbiRegistry(parameters.client))
  if (registry !== undefined) {
    const entry = parameters?.address === undefined ? undefined : registry.lookup(parameters.address)
    const own = entry?.abi === undefined ? undefined : custom(data, entry.abi, "registry", entry.label)
    if (own !== undefined) return own
    const merged = custom(data, registry.errors() as Abi, "registry", undefined)
    if (merged !== undefined) return { ...merged, contract: declaringLabel(registry, data) }
  }
  for (const abi of parameters?.abis ?? []) {
    const decoded = custom(data, abi, "abis", undefined)
    if (decoded !== undefined) return decoded
  }
  return custom(data, wellKnownErrorsAbi, "well-known", undefined) ?? { kind: "unknown", data }
}

/**
 * Decodes the revert in an error's cause chain, or revert data itself: `decodeRevertData`'s order, then, with
 * `lookup`, the signatures a database has for the selector. `undefined` when there is no revert data anywhere.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export const decodeRevert = async (
  errorOrData: unknown,
  parameters?: DecodeParameters & { readonly lookup?: SignatureLookup | undefined }
): Promise<DecodedRevert | undefined> => {
  const data = getRevertData(errorOrData)
  if (data === undefined) return undefined
  const decoded = decodeRevertData(data, parameters)
  if (decoded.kind !== "unknown" || parameters?.lookup === undefined || data.length < 10) return decoded
  const selector = slice(data, 0, 4)
  const signatures = (await parameters.lookup.lookup([selector])).get(selector) ?? []
  for (const signature of signatures) {
    const found = tryDecode(() => custom(data, [parseAbiItem(`error ${signature}`)] as Abi, "lookup", undefined))
    if (found !== undefined) return found
  }
  return decoded
}

/**
 * A log decoded with the ABI registered at its address (then the ABIs passed), with that address's label.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type DecodedLog = Log & {
  readonly eventName?: string | undefined
  readonly args?: unknown
  readonly label?: string | undefined
}

/**
 * Decodes logs with the registry (each log's address's ABI, then every registered ABI) and the ABIs passed; a log
 * nothing decodes keeps its raw fields.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export const decodeLogs = (
  client: Client | undefined,
  logs: ReadonlyArray<Log>,
  parameters?: { readonly abis?: ReadonlyArray<Abi> | undefined }
): ReadonlyArray<DecodedLog> => {
  const registry = client === undefined ? undefined : getAbiRegistry(client)
  return logs.map((log) => {
    const entry = registry?.lookup(log.address)
    const abis = [
      ...(entry?.abi === undefined ? [] : [entry.abi]),
      ...(parameters?.abis ?? []),
      ...(registry?.entries().flatMap((other) => (other.abi === undefined ? [] : [other.abi])) ?? [])
    ]
    for (const abi of abis) {
      const decoded = tryDecode(() =>
        decodeEventLog({ abi, data: log.data, topics: log.topics as [Hex, ...Array<Hex>], strict: true })
      )
      if (decoded !== undefined) {
        return { ...log, eventName: decoded.eventName, args: decoded.args, label: entry?.label }
      }
    }
    return { ...log, label: entry?.label }
  })
}
