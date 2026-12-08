/**
 * The trace a collector returns: every call frame of a validation with what its own steps did that ERC-7562 looks at.
 *
 * @since 0.0.1
 */
import type { Hex } from "viem"

/**
 * How a frame ended.
 *
 * @internal
 */
export type Outcome = "ok" | "revert" | "oog" | "error"

/**
 * An `EXTCODESIZE`, `EXTCODEHASH` or `EXTCODECOPY`: its target, whether the target had code then, and the opcode
 * after it (OP-051 allows `EXTCODESIZE ISZERO`).
 *
 * @internal
 */
export interface CodeAccess {
  readonly opcode: string
  readonly address: Hex
  readonly hasCode: boolean
  readonly next: string
}

/**
 * One call frame, with what its own steps did (not its children's). Addresses and slots are lowercase hex without
 * leading zeros in slots; `input` is the selector and first argument word of the input, at most 36 bytes (`0x` for a
 * creation).
 *
 * @internal
 */
export interface RawFrame {
  /** The calling frame's index, -1 for the top-level call. */
  readonly parent: number
  readonly type: string
  readonly from: Hex
  readonly to: Hex
  readonly input: Hex
  /** Only for `CALL`, `CALLCODE` and creations. */
  readonly value: Hex | null
  readonly outcome: Outcome
  readonly steps: number
  /** Counts of the opcodes the rules look at; any unassigned opcode counts as `UNDEFINED`. */
  readonly opcodes: Readonly<Record<string, number>>
  /** A `GAS` that was not followed by a `*CALL` (OP-012). */
  readonly gasNotBeforeCall: boolean
  readonly reads: ReadonlyArray<Hex>
  readonly writes: ReadonlyArray<Hex>
  readonly transientReads: ReadonlyArray<Hex>
  readonly transientWrites: ReadonlyArray<Hex>
  readonly code: ReadonlyArray<CodeAccess>
}

/**
 * What a collector returns: the frames in call order (index 0 is the top-level call), the `KECCAK256` inputs of 32 to
 * 128 bytes (for associated storage), the EIP-7702 delegated addresses accessed, and the call's own result.
 *
 * @internal
 */
export interface RawTrace {
  readonly steps: number
  readonly frames: ReadonlyArray<RawFrame>
  readonly keccak: ReadonlyArray<Hex>
  readonly delegated: ReadonlyArray<Hex>
  readonly output: Hex
  readonly reverted: boolean
}

/**
 * The opcodes the rules count (OP-011, OP-012, OP-080, creations); anything else is only stepped over.
 *
 * @internal
 */
export const countedOpcodes: ReadonlyArray<string> = [
  "ORIGIN",
  "GASPRICE",
  "BLOCKHASH",
  "COINBASE",
  "TIMESTAMP",
  "NUMBER",
  "DIFFICULTY",
  "GASLIMIT",
  "BASEFEE",
  "BLOBHASH",
  "BLOBBASEFEE",
  "SETCODEFROM",
  "SLOTNUM",
  "CREATE",
  "CREATE2",
  "INVALID",
  "SELFDESTRUCT",
  "GAS",
  "BALANCE",
  "SELFBALANCE",
  "UNDEFINED"
]

/**
 * A call to trace: what `simulationCall` builds.
 *
 * @internal
 */
export interface TracedCall {
  readonly from: Hex
  readonly to: Hex
  readonly data: Hex
  readonly gas: Hex
}
