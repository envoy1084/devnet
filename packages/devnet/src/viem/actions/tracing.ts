/**
 * Tracing with Geth's `callTracer`: the tree of calls a transaction made, decoded with the chain's ABI registry
 * (labels, functions and their results, reverts, events), and printed as a tree.
 *
 * @stability unstable
 * @since 0.0.1
 */
import {
  type Abi,
  type Address,
  type BlockTag,
  type Client,
  decodeEventLog,
  decodeFunctionData,
  decodeFunctionResult,
  formatTransactionRequest,
  type Hash,
  type Hex,
  hexToBigInt,
  numberToHex,
  type RpcStateOverride,
  slice,
  type TransactionRequest
} from "viem"

import { type DecodedRevert, decodeRevertData, traceOf } from "../decode.ts"
import { TraceUnavailableError } from "../errors.ts"
import { request } from "../internal/request.ts"
import { type AbiRegistry, getAbiRegistry } from "../registry.ts"

/**
 * One call frame of a `callTracer` trace, with its sub-calls and, when its contract's ABI is known, what it called,
 * returned, reverted with and emitted.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface CallTrace {
  /** `"CALL"`, `"STATICCALL"`, `"DELEGATECALL"`, `"CREATE"`, … */
  readonly type: string
  readonly from: Address
  readonly to?: Address | undefined
  readonly value?: bigint | undefined
  readonly gas: bigint
  readonly gasUsed: bigint
  readonly input: Hex
  readonly output?: Hex | undefined
  readonly error?: string | undefined
  readonly revertReason?: string | undefined
  readonly calls?: ReadonlyArray<CallTrace> | undefined
  readonly logs?: ReadonlyArray<{
    readonly address: Address
    readonly topics: ReadonlyArray<Hex>
    readonly data: Hex
    /** The event, when the emitter's ABI declares it. */
    readonly decoded?: { readonly eventName: string; readonly args: unknown } | undefined
  }>
  /** The label of `to` in the ABI registry. */
  readonly label?: string | undefined
  /** The function called, its arguments and (on success) its result, when `to`'s ABI is known. */
  readonly call?: {
    readonly functionName: string
    readonly args: ReadonlyArray<unknown>
    readonly result?: unknown
  } | undefined
  /** The revert, decoded, when the frame failed with revert data. */
  readonly revert?: DecodedRevert | undefined
}

/**
 * Options of the `callTracer`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface CallTracerConfig {
  readonly onlyTopCall?: boolean | undefined
  readonly withLog?: boolean | undefined
}

type RpcCallTrace = Omit<CallTrace, "value" | "gas" | "gasUsed" | "calls"> & {
  readonly value?: Hex | undefined
  readonly gas: Hex
  readonly gasUsed: Hex
  readonly calls?: ReadonlyArray<RpcCallTrace> | undefined
}

const tryDecode = <A>(decode: () => A): A | undefined => {
  try {
    return decode()
  } catch {
    return undefined
  }
}

/**
 * Converts a raw `callTracer` frame (hex quantities) and decodes it with the registry and `abis`: the label of each
 * address, the function called and its result, the revert, the events.
 *
 * @internal
 */
export const decodeTrace = (
  raw: unknown,
  registry: AbiRegistry,
  abis: ReadonlyArray<Abi> = []
): CallTrace => {
  const frame = raw as RpcCallTrace
  const to = frame.to
  const entry = to === undefined ? undefined : registry.lookup(to)
  const candidates = [...(entry?.abi === undefined ? [] : [entry.abi]), ...abis]
  let call: CallTrace["call"]
  for (const abi of frame.input.length < 10 ? [] : candidates) {
    const decoded = tryDecode(() => decodeFunctionData({ abi, data: frame.input }))
    if (decoded === undefined) continue
    const result = frame.error === undefined && frame.output !== undefined && frame.output !== "0x"
      ? tryDecode(() => decodeFunctionResult({ abi, functionName: decoded.functionName, data: frame.output! } as never))
      : undefined
    call = { functionName: decoded.functionName, args: decoded.args ?? [], result }
    break
  }
  const revert = frame.error !== undefined && frame.output !== undefined
    ? decodeRevertData(frame.output, { address: to, abis, registry })
    : undefined
  const logs = frame.logs?.map((log) => {
    const emitter = registry.lookup(log.address)
    const decoded = emitter?.abi === undefined ?
      undefined :
      tryDecode(() => decodeEventLogLoose(emitter.abi!, log.topics, log.data))
    return decoded === undefined ? log : { ...log, decoded }
  })
  return {
    ...frame,
    value: frame.value === undefined ? undefined : hexToBigInt(frame.value),
    gas: hexToBigInt(frame.gas),
    gasUsed: hexToBigInt(frame.gasUsed),
    calls: frame.calls?.map((child) => decodeTrace(child, registry, abis)),
    ...(logs === undefined ? {} : { logs }),
    ...(entry?.label === undefined ? {} : { label: entry.label }),
    ...(call === undefined ? {} : { call }),
    ...(revert === undefined ? {} : { revert })
  }
}

const decodeEventLogLoose = (abi: Abi, topics: ReadonlyArray<Hex>, data: Hex) => {
  const decoded = decodeEventLog({ abi, topics: topics as [Hex, ...Array<Hex>], data, strict: true })
  return { eventName: String(decoded.eventName), args: decoded.args as unknown }
}

/**
 * A tracing request, failing with `TraceUnavailableError` when the node lacks the method (-32601) or the tracer
 * (-32602 "unsupported tracer type").
 *
 * @internal
 */
export const traceRequest = async (client: Client, method: string, params: ReadonlyArray<unknown>) => {
  try {
    return await request<RpcCallTrace>(client, method, params)
  } catch (error) {
    for (let cause: unknown = error; cause instanceof Error; cause = cause.cause) {
      const code = (cause as { readonly code?: unknown }).code
      if (code === -32601 || (code === -32602 && /tracer/i.test(cause.message))) {
        throw new TraceUnavailableError({ method, cause: error as Error })
      }
    }
    throw error
  }
}

/**
 * Returns the call tree of a mined transaction, decoded with the registry (and `abis`). A node without the tracer
 * fails with `TraceUnavailableError`.
 *
 * **Details**
 *
 * Other tracers are reachable through `client.request({ method: "debug_traceTransaction", … })`, which
 * `DevnetRpcSchema` types.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function traceTransaction(
  client: Client,
  parameters: {
    readonly hash: Hash
    readonly tracerConfig?: CallTracerConfig | undefined
    readonly abis?: ReadonlyArray<Abi> | undefined
  }
): Promise<CallTrace> {
  const trace = await traceRequest(client, "debug_traceTransaction", [parameters.hash, {
    tracer: "callTracer",
    tracerConfig: parameters.tracerConfig ?? { withLog: true }
  }])
  return decodeTrace(trace, getAbiRegistry(client), parameters.abis)
}

/**
 * Returns the call tree of a call run on the state of `block` (`"latest"` by default), without mining it, decoded
 * with the registry (and `abis`).
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function traceCall(client: Client, parameters: {
  readonly request: TransactionRequest
  readonly block?: BlockTag | bigint | undefined
  readonly tracerConfig?: CallTracerConfig | undefined
  readonly stateOverride?: RpcStateOverride | undefined
  readonly abis?: ReadonlyArray<Abi> | undefined
}): Promise<CallTrace> {
  const block = typeof parameters.block === "bigint" ? numberToHex(parameters.block) : parameters.block ?? "latest"
  const trace = await traceRequest(client, "debug_traceCall", [
    formatTransactionRequest(parameters.request),
    block,
    {
      tracer: "callTracer",
      tracerConfig: parameters.tracerConfig ?? { withLog: true },
      ...(parameters.stateOverride === undefined ? {} : { stateOverrides: parameters.stateOverride })
    }
  ])
  return decodeTrace(trace, getAbiRegistry(client), parameters.abis)
}

/**
 * The frame a revert came from: from the root, the last failing sub-call, down to a failing frame with no failing
 * sub-call. `undefined` when the root did not fail.
 *
 * @stability unstable
 * @category utils
 * @since 0.0.1
 */
export const deepestRevert = (trace: CallTrace): CallTrace | undefined => {
  if (trace.error === undefined) return undefined
  let frame = trace
  for (;;) {
    const failing = [...(frame.calls ?? [])].reverse().find((call) => call.error !== undefined)
    if (failing === undefined) return frame
    frame = failing
  }
}

/**
 * The trace `traceOnFailure` attached to a failed request, found anywhere in the error's cause chain.
 *
 * @stability unstable
 * @category utils
 * @since 0.0.1
 */
export const getTrace = (error: unknown): CallTrace | undefined => {
  for (let cause: unknown = error; typeof cause === "object" && cause !== null;) {
    const trace = traceOf(cause)
    if (trace !== undefined) return trace as CallTrace
    cause = (cause as { readonly cause?: unknown }).cause
  }
  return undefined
}

const formatValue = (value: unknown): string =>
  typeof value === "bigint"
    ? value.toString()
    : Array.isArray(value)
    ? `[${value.map(formatValue).join(", ")}]`
    : typeof value === "object" && value !== null
    ? `{ ${Object.entries(value).map(([key, field]) => `${key}: ${formatValue(field)}`).join(", ")} }`
    : String(value)

const formatRevert = (revert: DecodedRevert | undefined, frame: CallTrace): string => {
  switch (revert?.kind) {
    case "custom":
      return `${revert.errorName}(${revert.args.map(formatValue).join(", ")})`
    case "reason":
      return revert.reason
    case "panic":
      return `panic: ${revert.description} (0x${revert.code.toString(16)})`
    case "unknown":
      return revert.data
    case "empty":
      return "(no data)"
    default:
      return frame.revertReason ?? frame.error ?? ""
  }
}

const describeCall = (frame: CallTrace): string => {
  const target = frame.label ?? frame.to ?? "?"
  if (frame.type === "CREATE" || frame.type === "CREATE2") {
    return `new ${frame.label ?? "contract"}@${frame.to ?? "?"} [${frame.type.toLowerCase()}]`
  }
  const call = frame.call !== undefined
    ? `${frame.call.functionName}(${frame.call.args.map(formatValue).join(", ")})`
    : frame.input === "0x"
    ? "receive()"
    : `${slice(frame.input, 0, Math.min(4, (frame.input.length - 2) / 2))}(…)`
  const value = frame.value !== undefined && frame.value > BigInt(0) ? `{value: ${frame.value}}` : ""
  const kind = frame.type === "DELEGATECALL" ? " [delegatecall]" : frame.type === "STATICCALL" ? " [staticcall]" : ""
  return `${target}::${call}${value}${kind}`
}

/**
 * Prints a trace as a tree, like `cast run`: gas, `Label::function(args)`, events, and how each frame ended.
 * Deterministic: no colours, no timing. `gas: false` leaves gas out, `logs: false` events, and frames deeper than
 * `maxDepth` print as `…`.
 *
 * **Example** (A call that reverted)
 *
 * ```ts import.meta.vitest
 * import { formatTrace } from "devnet/viem"
 *
 * const text = formatTrace({
 *   type: "CALL",
 *   from: "0x0000000000000000000000000000000000000001",
 *   to: "0x0000000000000000000000000000000000000002",
 *   label: "Vault",
 *   gas: BigInt(100000),
 *   gasUsed: BigInt(21500),
 *   input: "0xb6b55f25",
 *   error: "execution reverted",
 *   call: { functionName: "deposit", args: [BigInt(100)] },
 *   revert: { kind: "reason", reason: "paused" }
 * })
 * text // => "[21500] Vault::deposit(100)\n└─ ← [Revert] paused"
 * ```
 *
 * @stability unstable
 * @category utils
 * @since 0.0.1
 */
export const formatTrace = (
  trace: CallTrace,
  options?: {
    readonly gas?: boolean | undefined
    readonly logs?: boolean | undefined
    readonly maxDepth?: number | undefined
  }
): string => {
  const gas = options?.gas ?? true
  const logs = options?.logs ?? true
  const maxDepth = options?.maxDepth ?? Number.POSITIVE_INFINITY
  const lines: Array<string> = []
  const frameLines = (frame: CallTrace, depth: number): Array<Array<string>> => {
    const items: Array<Array<string>> = []
    if (logs) {
      for (const log of frame.logs ?? []) {
        items.push([
          log.decoded === undefined
            ? `emit ${log.topics[0] ?? "(anonymous)"}`
            : `emit ${log.decoded.eventName}(${formatValue(log.decoded.args)})`
        ])
      }
    }
    for (const child of frame.calls ?? []) {
      items.push(depth + 1 > maxDepth ? ["…"] : render(child, depth + 1))
    }
    items.push([
      frame.error !== undefined
        ? `← [Revert] ${formatRevert(frame.revert, frame)}`
        : frame.call?.result !== undefined
        ? `← [Return] ${formatValue(frame.call.result)}`
        : frame.output !== undefined && frame.output !== "0x" && frame.type !== "CREATE" && frame.type !== "CREATE2"
        ? `← [Return] ${frame.output}`
        : "← [Stop]"
    ])
    return items
  }
  const render = (frame: CallTrace, depth: number): Array<string> => {
    const head = `${gas ? `[${frame.gasUsed}] ` : ""}${describeCall(frame)}`
    const items = frameLines(frame, depth)
    return [
      head,
      ...items.flatMap((item, index) => {
        const last = index === items.length - 1
        return item.map((line, lineIndex) =>
          lineIndex === 0 ? `${last ? "└─ " : "├─ "}${line}` : `${last ? "   " : "│  "}${line}`
        )
      })
    ]
  }
  lines.push(...render(trace, 0))
  return lines.join("\n")
}
