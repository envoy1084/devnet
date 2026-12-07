/**
 * Tracing with Geth's `callTracer`: the tree of calls a transaction made.
 *
 * @stability unstable
 * @since 0.0.1
 */
import {
  type Address,
  type BlockTag,
  type Client,
  formatTransactionRequest,
  type Hash,
  type Hex,
  hexToBigInt,
  numberToHex,
  type RpcStateOverride,
  type TransactionRequest
} from "viem"

import { request } from "../internal/request.ts"

/**
 * One call frame of a `callTracer` trace, with its sub-calls.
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
  /** Set when the frame failed, such as `"execution reverted"`. */
  readonly error?: string | undefined
  readonly revertReason?: string | undefined
  readonly calls?: ReadonlyArray<CallTrace> | undefined
  readonly logs?: ReadonlyArray<{ readonly address: Address; readonly topics: ReadonlyArray<Hex>; readonly data: Hex }>
}

/**
 * The options of Geth's `callTracer`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface CallTracerConfig {
  /** Trace the top call only. */
  readonly onlyTopCall?: boolean | undefined
  /** Include the logs each frame emitted. */
  readonly withLog?: boolean | undefined
}

type RpcCallTrace = Omit<CallTrace, "value" | "gas" | "gasUsed" | "calls"> & {
  readonly value?: Hex | undefined
  readonly gas: Hex
  readonly gasUsed: Hex
  readonly calls?: ReadonlyArray<RpcCallTrace> | undefined
}

const formatCallTrace = (frame: RpcCallTrace): CallTrace => ({
  ...frame,
  value: frame.value === undefined ? undefined : hexToBigInt(frame.value),
  gas: hexToBigInt(frame.gas),
  gasUsed: hexToBigInt(frame.gasUsed),
  calls: frame.calls?.map(formatCallTrace)
})

/**
 * Returns the call tree of a mined transaction.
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
  parameters: { readonly hash: Hash; readonly tracerConfig?: CallTracerConfig | undefined }
): Promise<CallTrace> {
  const trace = await request<RpcCallTrace>(client, "debug_traceTransaction", [parameters.hash, {
    tracer: "callTracer",
    tracerConfig: parameters.tracerConfig ?? {}
  }])
  return formatCallTrace(trace)
}

/**
 * Returns the call tree of a call run on the state of `block` (`"latest"` by default), without mining it.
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
}): Promise<CallTrace> {
  const block = typeof parameters.block === "bigint" ? numberToHex(parameters.block) : parameters.block ?? "latest"
  const trace = await request<RpcCallTrace>(client, "debug_traceCall", [
    formatTransactionRequest(parameters.request),
    block,
    {
      tracer: "callTracer",
      tracerConfig: parameters.tracerConfig ?? {},
      ...(parameters.stateOverride === undefined ? {} : { stateOverrides: parameters.stateOverride })
    }
  ])
  return formatCallTrace(trace)
}
