/**
 * @since 0.0.1
 */
import type { EIP1193RequestFn } from "viem"

import { decodeTrace, deepestRevert, formatTrace } from "../actions/tracing.ts"
import { attachTrace } from "../decode.ts"
import type { AbiRegistry } from "../registry.ts"

/**
 * The methods whose reverts are traced: calls, and what a node runs before a send (viem fills a transaction with
 * `eth_fillTransaction`, which estimates its gas).
 */
const traced = new Set([
  "eth_call",
  "eth_estimateGas",
  "eth_fillTransaction",
  "eth_sendTransaction",
  "eth_sendTransactionSync"
])

const reverted = (error: unknown): boolean => {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if ((cause as { readonly code?: unknown }).code === 3 || /execution reverted/i.test(cause.message)) return true
  }
  return false
}

/**
 * Wraps a transport's request so a call that reverts is traced with `debug_traceCall` on the same state: the decoded
 * trace is attached to the error (`getTrace`) and its deepest failing frame appended to its message. The original
 * error is rethrown, its class unchanged; a trace that fails adds one line instead.
 *
 * @internal
 */
export const withTraceOnFailure = (request: EIP1193RequestFn, registry: AbiRegistry): EIP1193RequestFn =>
  (async (args, options) => {
    try {
      return await request(args, options)
    } catch (error) {
      if (!traced.has(args.method) || !Array.isArray(args.params) || !reverted(error) || !(error instanceof Error)) {
        throw error
      }
      const [call, block, stateOverride] = args.params as ReadonlyArray<unknown>
      try {
        const raw = await request({
          method: "debug_traceCall",
          params: [call, block ?? "latest", {
            tracer: "callTracer",
            tracerConfig: { withLog: true },
            ...(stateOverride === undefined ? {} : { stateOverrides: stateOverride })
          }]
        } as never, options)
        const trace = decodeTrace(raw, registry)
        attachTrace(error, trace)
        error.message = `${error.message}\n\nTrace:\n${formatTrace(trace)}`
        const deepest = deepestRevert(trace)
        if (deepest !== undefined && deepest !== trace) {
          error.message = `${error.message}\n\nReverted in:\n${formatTrace(deepest, { logs: false })}`
        }
      } catch (traceError) {
        error.message = `${error.message}\n\ntrace unavailable: ${(traceError as Error).message.split("\n")[0]}`
      }
      throw error
    }
  }) as EIP1193RequestFn
