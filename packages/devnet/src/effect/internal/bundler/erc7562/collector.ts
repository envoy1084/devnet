/**
 * Tracing a validation for ERC-7562: what every call frame did that the rules look at. The default collector is a
 * JS tracer anvil runs (a few KB per trace); the struct logger is the fallback and the oracle the tests hold the JS
 * tracer to, converted here to the same `RawTrace`.
 *
 * @since 0.0.1
 */
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import { type Client, createClient, type Hex, http } from "viem"

import type { BundlerRpcError } from "../errors.ts"
import { request } from "../node.ts"
import type { StateOverride } from "../simulation.ts"
import { countedOpcodes, type RawTrace, type TracedCall } from "./rawTrace.ts"
import { fromStructLogs, structTargets, type StructTrace } from "./structLogs.ts"

/**
 * Which collector traces validations.
 *
 * @internal
 */
export type Collector = "js" | "struct"

/**
 * A trace the collector could not take: a bug in devnet or an anvil it does not support, never a pass.
 *
 * @internal
 */
export class CollectorFailed extends Data.TaggedError("CollectorFailed")<{
  readonly collector: Collector
  readonly errors: ReadonlyArray<string>
}> {
  override get message() {
    return `the ${this.collector} validation collector failed: ${this.errors.slice(0, 3).join("; ")}`
  }
}

/** Bounds a trace's keccak inputs: associated storage needs the mapping keys, not every hash. */
const maxKeccak = 4096

// Anvil's JS engine: stack values are BigInts, memory and code are Uint8Arrays, a successful frame's error is
// undefined. Each step runs in try/catch so a surprise is reported, never skipped.
const source = `{
  counted: ${JSON.stringify(Object.fromEntries(countedOpcodes.map((opcode) => [opcode, true])))},
  calls: { CALL: true, STATICCALL: true, DELEGATECALL: true, CALLCODE: true },
  frames: [], stack: [], keccak: [], seenKeccak: {}, delegated: {}, errors: [], steps: 0,
  pendingGas: -1, pendingCode: null,
  hex: function (value) { return "0x" + value.toString(16) },
  address: function (value) { var digits = value.toString(16); if (digits.length > 40) digits = digits.slice(-40); while (digits.length < 40) digits = "0" + digits; return "0x" + digits },
  open: function (parent, type, from, to, input, value) {
    this.frames.push({ parent: parent, type: type, from: from, to: to, input: input, value: value, outcome: "ok",
      steps: 0, opcodes: {}, gasNotBeforeCall: false, reads: {}, writes: {}, transientReads: {}, transientWrites: {}, code: {} })
    this.stack.push(this.frames.length - 1)
  },
  outcomeOf: function (error) {
    if (error === undefined || error === null || error === "") return "ok"
    var text = String(error)
    if (/revert/i.test(text)) return "revert"
    if (/out ?of ?gas/i.test(text)) return "oog"
    return "error"
  },
  noteDelegated: function (address, code) {
    if (code.length >= 3 && code[0] === 0xef && code[1] === 0x01 && code[2] === 0x00) this.delegated[address] = true
  },
  step: function (log, db) {
    try {
      this.steps++
      if (this.stack.length === 0) this.open(-1, "CALL", "0x", "0x", "0x", null)
      var index = this.stack[this.stack.length - 1]
      var frame = this.frames[index]
      if (log.getDepth() !== this.stack.length) this.errors.push("depth " + log.getDepth() + " in frame " + this.stack.length)
      var op = log.op.toString()
      if (op === "PREVRANDAO") op = "DIFFICULTY"
      if (op === "SHA3") op = "KECCAK256"
      if (!/^[A-Z][A-Z0-9]*$/.test(op) || op === "UNKNOWN") op = "UNDEFINED"
      frame.steps++
      if (this.pendingGas >= 0) {
        if (!this.calls[op]) this.frames[this.pendingGas].gasNotBeforeCall = true
        this.pendingGas = -1
      }
      if (this.pendingCode !== null) {
        var access = this.pendingCode
        this.frames[access.frame].code[access.opcode + ":" + access.address + ":" + op] =
          { opcode: access.opcode, address: access.address, hasCode: access.hasCode, next: op }
        this.pendingCode = null
      }
      if (this.counted[op]) frame.opcodes[op] = (frame.opcodes[op] || 0) + 1
      if (op === "GAS") this.pendingGas = index
      else if (op === "SLOAD") frame.reads[this.hex(log.stack.peek(0))] = true
      else if (op === "SSTORE") frame.writes[this.hex(log.stack.peek(0))] = true
      else if (op === "TLOAD") frame.transientReads[this.hex(log.stack.peek(0))] = true
      else if (op === "TSTORE") frame.transientWrites[this.hex(log.stack.peek(0))] = true
      else if (op === "EXTCODESIZE" || op === "EXTCODEHASH" || op === "EXTCODECOPY") {
        var target = this.address(log.stack.peek(0))
        var code = db.getCode(toAddress(target))
        this.noteDelegated(target, code)
        this.pendingCode = { frame: index, opcode: op, address: target, hasCode: code.length > 0 }
      } else if (this.calls[op]) {
        var callee = this.address(log.stack.peek(1))
        this.noteDelegated(callee, db.getCode(toAddress(callee)))
      } else if (op === "KECCAK256" && this.keccak.length < ${maxKeccak}) {
        var length = Number(log.stack.peek(1))
        if (length >= 32 && length <= 128) {
          var offset = Number(log.stack.peek(0))
          var input = toHex(log.memory.slice(offset, offset + length))
          if (!this.seenKeccak[input]) { this.seenKeccak[input] = true; this.keccak.push(input) }
        }
      }
    } catch (error) {
      this.errors.push(String(error))
    }
  },
  enter: function (callFrame) {
    try {
      var type = callFrame.getType()
      var creation = type === "CREATE" || type === "CREATE2"
      var value = type === "CALL" || type === "CALLCODE" || creation ? this.hex(callFrame.getValue() || 0) : null
      var input = creation ? "0x" : toHex(callFrame.getInput()).slice(0, 74)
      this.open(this.stack[this.stack.length - 1], type, toHex(callFrame.getFrom()), toHex(callFrame.getTo()), input, value)
    } catch (error) {
      this.errors.push(String(error))
    }
  },
  exit: function (result) {
    try {
      var frame = this.frames[this.stack.pop()]
      frame.outcome = this.outcomeOf(result.getError())
      // A failed CREATE has no address (the struct logger cannot know the one it would have had).
      if (frame.type === "CREATE" && frame.outcome !== "ok") frame.to = "0x0000000000000000000000000000000000000000"
    } catch (error) {
      this.errors.push(String(error))
    }
  },
  fault: function () {},
  keys: function (record) { return Object.keys(record) },
  values: function (record) { var keys = Object.keys(record), out = []; for (var i = 0; i < keys.length; i++) out.push(record[keys[i]]); return out },
  result: function (context) {
    try {
      if (this.frames.length === 0) this.open(-1, "CALL", "0x", "0x", "0x", null)
      var root = this.frames[0]
      root.type = context.type
      root.from = toHex(context.from)
      root.to = toHex(context.to)
      root.input = toHex(context.input).slice(0, 74)
      root.value = this.hex(context.value || 0)
      root.outcome = this.outcomeOf(context.error)
      for (var i = 0; i < this.frames.length; i++) {
        var frame = this.frames[i]
        frame.reads = this.keys(frame.reads)
        frame.writes = this.keys(frame.writes)
        frame.transientReads = this.keys(frame.transientReads)
        frame.transientWrites = this.keys(frame.transientWrites)
        frame.code = this.values(frame.code)
      }
      return {
        steps: this.steps, frames: this.frames, keccak: this.keccak, delegated: this.keys(this.delegated),
        output: toHex(context.output), reverted: this.outcomeOf(context.error) !== "ok", errors: this.errors
      }
    } catch (error) {
      return { errors: this.errors.concat([String(error)]) }
    }
  }
}`

/**
 * The JS collector's source, as anvil's `debug_traceCall` takes it.
 *
 * @internal
 */
export const collectorSource: string = source

const lowercaseOverride = (stateOverride: StateOverride) =>
  new Map(Object.entries(stateOverride).map(([address, entry]) => [address.toLowerCase(), entry]))

const ordered = (trace: RawTrace): RawTrace => ({ ...trace, delegated: [...trace.delegated].sort() })

/**
 * What a trace runs with: the simulation's state override, and a later block time (a queued op's window).
 *
 * @internal
 */
export interface TraceOptions {
  readonly stateOverride: StateOverride
  readonly time?: Hex | undefined
}

const blockOverrides = (options: TraceOptions) =>
  options.time === undefined ? {} : { blockOverrides: { time: options.time } }

/**
 * Traces `call` with the JS collector (`tracer` replaces its source only in tests). Errors inside the tracer are a
 * defect.
 *
 * @internal
 */
export const traceJs = (
  client: Client,
  call: TracedCall,
  options: TraceOptions & { readonly tracer?: string | undefined }
): Effect.Effect<RawTrace, BundlerRpcError> =>
  Effect.flatMap(
    request<RawTrace & { readonly errors?: ReadonlyArray<string> }>(client, "debug_traceCall", [
      call,
      "latest",
      { tracer: options.tracer ?? collectorSource, stateOverrides: options.stateOverride, ...blockOverrides(options) }
    ]),
    ({ errors, ...trace }) =>
      errors !== undefined && errors.length > 0
        ? Effect.die(new CollectorFailed({ collector: "js", errors }))
        : Effect.succeed(ordered(trace))
  )

/**
 * A client for the struct logger: its traces are tens of megabytes, above viem's default response limit.
 *
 * @internal
 */
export const structClient = (url: string): Client =>
  createClient({ transport: http(url, { retryCount: 0, maxResponseBodySize: 512 * 1024 * 1024 }) })

/**
 * Traces `call` with the struct logger (through a `structClient`) and converts its steps; the code of the addresses
 * the steps alone do not tell apart is read with `eth_getCode` (under the same overrides).
 *
 * @internal
 */
export const traceStruct = (
  client: Client,
  call: TracedCall,
  options: TraceOptions
): Effect.Effect<RawTrace, BundlerRpcError> =>
  Effect.gen(function*() {
    const trace = yield* request<StructTrace>(client, "debug_traceCall", [
      call,
      "latest",
      {
        stateOverrides: options.stateOverride,
        ...blockOverrides(options),
        enableMemory: true,
        disableStorage: true,
        enableReturnData: false
      }
    ])
    const overrides = lowercaseOverride(options.stateOverride)
    const codes = new Map<string, Hex>()
    yield* Effect.forEach(structTargets(trace.structLogs, call), (address) => {
      const overridden = overrides.get(address)?.code
      if (overridden !== undefined) return Effect.sync(() => codes.set(address, overridden))
      return Effect.map(
        request<Hex>(client, "eth_getCode", [address, "latest"]),
        (code) => codes.set(address, code)
      )
    }, { concurrency: 8, discard: true })
    const converted = fromStructLogs(trace, call, codes)
    if (converted.errors.length > 0) {
      return yield* Effect.die(new CollectorFailed({ collector: "struct", errors: converted.errors }))
    }
    return ordered(converted.trace)
  })

/**
 * Traces `call` with `collector`.
 *
 * @internal
 */
export const collect = (
  client: Client,
  call: TracedCall,
  options: TraceOptions & { readonly collector: Collector }
): Effect.Effect<RawTrace, BundlerRpcError> =>
  options.collector === "js" ? traceJs(client, call, options) : traceStruct(client, call, options)
