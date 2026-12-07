/**
 * @since 0.0.1
 */
import { type Abi, type Address, decodeErrorResult, decodeFunctionData, type Hex } from "viem"

import type { CallTrace } from "../actions/tracing.ts"
import type { RevertFrame } from "../errors.ts"
import type { AbiRegistry } from "../registry.ts"

// Solidity's panic codes, as its documentation names them.
const panics: Readonly<Record<number, string>> = {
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
    ? panics[Number(revert.args?.[0])] ?? `panic ${String(revert.args?.[0])}`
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
