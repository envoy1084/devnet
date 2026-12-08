/**
 * The struct logger's steps converted to the JS collector's `RawTrace`. Frames are rebuilt from depth changes: a
 * `*CALL` or creation opens one, and the step after it either runs inside it (it has code) or is back in the caller
 * (no code: the frame is opened and closed at once, with the call's result from the caller's stack).
 *
 * @since 0.0.1
 */
import { getContractAddress, type Hex, numberToHex } from "viem"

import {
  type CodeAccess,
  countedOpcodes,
  type Outcome,
  type RawFrame,
  type RawTrace,
  type TracedCall
} from "./rawTrace.ts"

interface StructLog {
  readonly op: string
  readonly depth: number
  readonly gas: number
  readonly gasCost: number
  readonly stack?: ReadonlyArray<string> | undefined
  readonly memory?: ReadonlyArray<string> | undefined
  readonly error?: string | undefined
}

/**
 * The struct logger's answer to `debug_traceCall`.
 *
 * @internal
 */
export interface StructTrace {
  readonly failed: boolean
  readonly returnValue: string
  readonly structLogs: ReadonlyArray<StructLog>
}

// An address the frames refer to before it is known: a creation's, set when it returns.
interface Box {
  address: Hex
}

interface Frame {
  readonly parent: number
  readonly type: string
  readonly from: Box
  readonly to: Box
  readonly context: Box
  readonly input: Hex
  readonly value: Hex | null
  outcome: Outcome
  steps: number
  last: StructLog | undefined
  readonly opcodes: Record<string, number>
  gasNotBeforeCall: boolean
  readonly reads: Set<Hex>
  readonly writes: Set<Hex>
  readonly transientReads: Set<Hex>
  readonly transientWrites: Set<Hex>
  readonly code: Map<string, CodeAccess>
}

const calls = new Set(["CALL", "STATICCALL", "DELEGATECALL", "CALLCODE"])
const creations = new Set(["CREATE", "CREATE2"])
const extcode = new Set(["EXTCODESIZE", "EXTCODEHASH", "EXTCODECOPY"])
const counted = new Set(countedOpcodes)
const emptyCodeHash = BigInt("0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470")
const zero = BigInt(0)

const opcodeOf = (name: string) => {
  if (name === "DIFFICULTY") return "PREVRANDAO"
  if (name === "SHA3") return "KECCAK256"
  return /^[A-Z][A-Z0-9]*$/.test(name) && name !== "UNKNOWN" ? name : "UNDEFINED"
}

const peek = (log: StructLog, depth: number): bigint => {
  const stack = log.stack ?? []
  const word = stack[stack.length - 1 - depth]
  return word === undefined ? zero : BigInt(word)
}

const hex = (value: bigint): Hex => `0x${value.toString(16)}`
// The EVM reads an address from the low 160 bits of a stack word.
const address = (value: bigint): Hex => `0x${value.toString(16).slice(-40).padStart(40, "0")}`

// Memory before the step; reads past its end are zeros, as the EVM expands it.
const readMemory = (log: StructLog, offset: bigint, length: number): Hex => {
  const words = (log.memory ?? []).map((word) => (word.startsWith("0x") ? word.slice(2) : word)).join("")
  const start = Number(offset) * 2
  return `0x${words.slice(start, start + length * 2).padEnd(length * 2, "0")}`
}

const outcomeOf = (log: StructLog | undefined): Outcome => {
  if (log === undefined) return "ok"
  if (opcodeOf(log.op) === "REVERT") return "revert"
  if (log.error === undefined || log.error === null) return "ok"
  return /out ?of ?gas/i.test(log.error) ? "oog" : "error"
}

/**
 * The addresses whose code the conversion needs: every `*CALL` and `EXTCODE*` target.
 *
 * @internal
 */
export const structTargets = (logs: ReadonlyArray<StructLog>, call: TracedCall): ReadonlyArray<string> => {
  const targets = new Set<string>([call.to.toLowerCase()])
  for (const log of logs) {
    const op = opcodeOf(log.op)
    if (calls.has(op) && log.error === undefined) targets.add(address(peek(log, 1)))
    if (extcode.has(op)) targets.add(address(peek(log, 0)))
  }
  return [...targets]
}

/**
 * Converts struct logs to a `RawTrace`; `codes` holds the code of every address `structTargets` named.
 *
 * @internal
 */
export const fromStructLogs = (
  trace: StructTrace,
  call: TracedCall,
  codes: ReadonlyMap<string, Hex>
): { readonly trace: RawTrace; readonly errors: ReadonlyArray<string> } => {
  const errors: Array<string> = []
  const frames: Array<Frame> = []
  const keccak: Array<Hex> = []
  const seenKeccak = new Set<Hex>()
  const delegated = new Set<Hex>()
  const logs = trace.structLogs

  const hasCode = (target: Hex) => (codes.get(target) ?? "0x") !== "0x"
  const noteDelegated = (target: Hex) => {
    if ((codes.get(target) ?? "0x").startsWith("0xef0100")) delegated.add(target)
  }
  const open = (
    fields: Pick<Frame, "parent" | "type" | "from" | "to" | "context" | "input" | "value">
  ) => {
    frames.push({
      ...fields,
      outcome: "ok",
      steps: 0,
      last: undefined,
      opcodes: {},
      gasNotBeforeCall: false,
      reads: new Set(),
      writes: new Set(),
      transientReads: new Set(),
      transientWrites: new Set(),
      code: new Map()
    })
    return frames.length - 1
  }

  const rootTo = { address: call.to.toLowerCase() as Hex }
  const stack = [
    open({
      parent: -1,
      type: "CALL",
      from: { address: call.from.toLowerCase() as Hex },
      to: rootTo,
      context: rootTo,
      input: call.data.slice(0, 74) as Hex,
      value: "0x0"
    })
  ]
  // A frame ends at the first step back in its caller: its last step says how, and a creation's address is the
  // caller's top of stack.
  const close = (index: number, after: StructLog | undefined) => {
    const frame = frames[index]!
    frame.outcome = outcomeOf(frame.last)
    if (!creations.has(frame.type)) return
    const created = after === undefined ? zero : peek(after, 0)
    if (frame.type === "CREATE") frame.to.address = address(created)
    // A constructor that returned but created nothing failed to store its code: out of gas when what was left after
    // RETURN cannot pay 200 gas a byte, otherwise a code rule (size, 0xEF prefix).
    if (frame.outcome === "ok" && created === zero && frame.last !== undefined) {
      const left = frame.last.gas - frame.last.gasCost
      frame.outcome = BigInt(left) < BigInt(200) * peek(frame.last, 1) ? "oog" : "error"
    }
  }

  let pendingGas = -1
  let pendingCode: { readonly frame: number; readonly opcode: string; readonly address: Hex } | undefined
  for (let index = 0; index < logs.length; index++) {
    const log = logs[index]!
    while (log.depth < stack.length) close(stack.pop()!, log)
    if (log.depth > stack.length) {
      errors.push(`step ${index} at depth ${log.depth} outside any frame (${stack.length})`)
      break
    }
    const current = stack[stack.length - 1]!
    const frame = frames[current]!
    const op = opcodeOf(log.op)
    frame.steps++
    frame.last = log
    if (pendingGas >= 0) {
      if (!calls.has(op)) frames[pendingGas]!.gasNotBeforeCall = true
      pendingGas = -1
    }
    if (pendingCode !== undefined) {
      const result = peek(log, 0)
      const found = pendingCode.opcode === "EXTCODESIZE"
        ? result !== zero
        : pendingCode.opcode === "EXTCODEHASH"
        ? result !== zero && result !== emptyCodeHash
        : hasCode(pendingCode.address)
      frames[pendingCode.frame]!.code.set(`${pendingCode.opcode}:${pendingCode.address}:${op}`, {
        opcode: pendingCode.opcode,
        address: pendingCode.address,
        hasCode: found,
        next: op
      })
      pendingCode = undefined
    }
    if (counted.has(op)) frame.opcodes[op] = (frame.opcodes[op] ?? 0) + 1

    if (op === "GAS") pendingGas = current
    else if (op === "SLOAD") frame.reads.add(hex(peek(log, 0)))
    else if (op === "SSTORE") frame.writes.add(hex(peek(log, 0)))
    else if (op === "TLOAD") frame.transientReads.add(hex(peek(log, 0)))
    else if (op === "TSTORE") frame.transientWrites.add(hex(peek(log, 0)))
    else if (extcode.has(op)) {
      const target = address(peek(log, 0))
      noteDelegated(target)
      pendingCode = { frame: current, opcode: op, address: target }
    } else if (op === "KECCAK256" && keccak.length < 4096) {
      const length = peek(log, 1)
      if (length >= BigInt(32) && length <= BigInt(128)) {
        const input = readMemory(log, peek(log, 0), Number(length))
        if (!seenKeccak.has(input)) {
          seenKeccak.add(input)
          keccak.push(input)
        }
      }
    } else if ((calls.has(op) || creations.has(op)) && log.error === undefined) {
      const creation = creations.has(op)
      // A CREATE2 address follows from its input; a CREATE's is known when it returns.
      const to: Box = {
        address: op === "CREATE2"
          ? getContractAddress({
            opcode: "CREATE2",
            from: frame.context.address,
            salt: numberToHex(peek(log, 3), { size: 32 }),
            bytecode: readMemory(log, peek(log, 1), Number(peek(log, 2)))
          }).toLowerCase() as Hex
          : creation
          ? "0x"
          : address(peek(log, 1))
      }
      if (!creation) noteDelegated(to.address)
      // CALL and CALLCODE carry a value before their input; DELEGATECALL and STATICCALL do not.
      const withValue = op === "CALL" || op === "CALLCODE"
      const inputOffset = withValue ? 3 : 2
      const child = open({
        parent: current,
        type: op,
        from: frame.context,
        to,
        context: op === "DELEGATECALL" || op === "CALLCODE" ? frame.context : to,
        input: creation
          ? "0x"
          : readMemory(log, peek(log, inputOffset), Math.min(Number(peek(log, inputOffset + 1)), 36)),
        value: withValue ? hex(peek(log, 2)) : creation ? hex(peek(log, 0)) : null
      })
      const next = logs[index + 1]
      if (next !== undefined && next.depth === log.depth + 1) {
        stack.push(child)
      } else {
        // No code ran: the call's result (or the created address) is on the caller's stack.
        const result = next === undefined ? zero : peek(next, 0)
        frames[child]!.outcome = result === zero ? "error" : "ok"
        if (op === "CREATE") to.address = address(result)
      }
    }
  }
  while (stack.length > 0) close(stack.pop()!, undefined)

  const returnValue = trace.returnValue.startsWith("0x") ? trace.returnValue.slice(2) : trace.returnValue
  return {
    errors,
    trace: {
      steps: logs.length,
      frames: frames.map((frame): RawFrame => ({
        parent: frame.parent,
        type: frame.type,
        from: frame.from.address,
        to: frame.to.address,
        input: frame.input,
        value: frame.value,
        outcome: frame.outcome,
        steps: frame.steps,
        opcodes: frame.opcodes,
        gasNotBeforeCall: frame.gasNotBeforeCall,
        reads: [...frame.reads],
        writes: [...frame.writes],
        transientReads: [...frame.transientReads],
        transientWrites: [...frame.transientWrites],
        code: [...frame.code.values()]
      })),
      keccak,
      delegated: [...delegated],
      output: `0x${returnValue}`,
      reverted: trace.failed
    }
  }
}
