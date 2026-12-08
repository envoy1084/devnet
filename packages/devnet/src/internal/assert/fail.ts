/**
 * Failing an assertion, and decoding the revert it is about.
 *
 * @since 0.0.1
 */
import type { Abi, Client, Hex } from "viem"

import { type CallTrace, deepestRevert, formatTrace } from "../../viem/actions/tracing.ts"
import { type DecodedRevert, decodeRevertData } from "../../viem/decode.ts"
import { render } from "./match.ts"

/**
 * A failed assertion: what was asserted, the actual and expected values (test runners diff them), and the decoded
 * trace of the deepest failing call when one was available.
 *
 * @stability unstable
 * @category errors
 * @since 0.0.1
 */
export class DevnetAssertionError extends Error {
  override readonly name = "DevnetAssertionError"
  readonly assertion: string
  readonly actual: unknown
  readonly expected: unknown
  readonly operator: string
  readonly trace: string | undefined
  /** Asks test runners to show a diff of `expected` and `actual`. */
  readonly showDiff = true

  constructor(parameters: {
    readonly assertion: string
    readonly message: string
    readonly actual?: unknown
    readonly expected?: unknown
    readonly operator?: string | undefined
    readonly trace?: CallTrace | undefined
  }) {
    const trace = parameters.trace === undefined
      ? undefined
      : formatTrace(deepestRevert(parameters.trace) ?? parameters.trace)
    super(`${parameters.assertion}: ${parameters.message}${trace === undefined ? "" : `\n\n${trace}`}`)
    this.assertion = parameters.assertion
    this.actual = parameters.actual
    this.expected = parameters.expected
    this.operator = parameters.operator ?? "strictEqual"
    this.trace = trace
  }
}

/**
 * A decoded revert as an assertion message names it.
 *
 * @internal
 */
export const describe = (revert: DecodedRevert): string => {
  switch (revert.kind) {
    case "custom":
      return `${revert.errorName}(${revert.args.map(render).join(", ")})`
    case "reason":
      return `reason ${JSON.stringify(revert.reason)}`
    case "panic":
      return `panic 0x${revert.code.toString(16)} (${revert.description})`
    case "unknown":
      return `unknown error ${revert.data}`
    case "empty":
      return "a revert without data"
  }
}

/**
 * Decodes revert data with the contract's own ABI first, then the registry and the rest of the decode order.
 *
 * @internal
 */
export const decodeWith = (client: Client, data: Hex, abi: Abi | undefined): DecodedRevert => {
  if (abi !== undefined) {
    const own = decodeRevertData(data, { abis: [abi] })
    if (own.kind === "custom" && own.source === "abis") return own
  }
  return decodeRevertData(data, { client, abis: abi === undefined ? [] : [abi] })
}
