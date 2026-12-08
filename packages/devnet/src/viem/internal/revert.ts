/**
 * @since 0.0.1
 */
import { type Abi, type Address, decodeErrorResult, decodeFunctionData, type Hex } from "viem"

import type { CallTrace } from "../actions/tracing.ts"
import { panicDescriptions } from "../decode.ts"
import type { RevertFrame } from "../errors.ts"
import type { AbiRegistry } from "../registry.ts"

/**
 * The deepest failing frame of a call tree: from the root, follow the last failing sub-call until a frame has none.
 *
 * @internal
 */
export const deepestFailure = (trace: CallTrace): { readonly frame: CallTrace; readonly depth: number } => {
  let frame = trace
  let depth = 0
  for (;;) {
    const failing = [...(frame.calls ?? [])].reverse().find((call) => call.error !== undefined)
    if (failing === undefined) return { frame, depth }
    frame = failing
    depth++
  }
}

const tryDecode = <A>(decode: () => A): A | undefined => {
  try {
    return decode()
  } catch {
    return undefined
  }
}

/**
 * Decodes a failing frame with the registry: the call with the ABI registered at its address, the revert data with
 * that ABI, then with every registered error, then as `Error(string)` or `Panic(uint256)`.
 *
 * @internal
 */
export const decodeFrame = (frame: CallTrace, depth: number, registry: AbiRegistry): RevertFrame => {
  const to = (frame.to ?? frame.from) as Address
  const entry = registry.lookup(to)
  const data = frame.output !== undefined && frame.output !== "0x" ? frame.output : undefined
  const call = entry?.abi === undefined
    ? undefined
    : tryDecode(() => decodeFunctionData({ abi: entry.abi!, data: frame.input }))
  const abis: ReadonlyArray<Abi> = [...(entry?.abi === undefined ? [] : [entry.abi]), registry.errors() as Abi, []]
  let revert: { readonly errorName: string; readonly args: ReadonlyArray<unknown> | undefined } | undefined
  for (const abi of data === undefined ? [] : abis) {
    revert = tryDecode(() => decodeErrorResult({ abi, data: data as Hex }))
    if (revert !== undefined) break
  }
  const reason = revert?.errorName === "Error"
    ? String(revert.args?.[0])
    : revert?.errorName === "Panic"
    ? panicDescriptions[Number(revert.args?.[0])] ?? `panic ${String(revert.args?.[0])}`
    : frame.revertReason
  return {
    to,
    label: entry?.label,
    functionName: call?.functionName,
    errorName: revert?.errorName,
    args: revert?.args,
    reason,
    data,
    depth
  }
}
