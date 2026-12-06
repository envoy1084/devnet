/**
 * Line logs of the processes a devnet runs.
 *
 * Every process (anvil, a bundler, a container) writes into its own `Logs`: output is split into whole lines,
 * stripped of terminal colours, redacted and truncated before it is stored. The last lines are kept in a buffer
 * that outlives the process, so a failing test can still attach what a crashed node printed, and live subscribers
 * follow new lines without ever slowing the process down.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import { dual } from "effect/Function"
import * as Hash from "effect/Hash"
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as PubSub from "effect/PubSub"
import type * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"

import { stripAnsi } from "./internal/ansi.ts"
import * as RingBuffer from "./internal/ringBuffer.ts"
import * as Redaction from "./Redaction.ts"

const TypeId = "~devnet/effect/Logs"
const LogLineTypeId = "~devnet/effect/Logs/LogLine"

/**
 * The stream a line came from: the process's `stdout` or `stderr`, or `system` for lines devnet writes itself.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type StreamName = "stdout" | "stderr" | "system"

/**
 * One line of a process's output, as stored: without terminal colours, redacted, and truncated to
 * `MaxLineLength`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface LogLine extends Equal.Equal, Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [LogLineTypeId]: typeof LogLineTypeId
  /** The process that printed the line, such as `"anvil"` or `"alto"`. */
  readonly source: string
  /** The chain the process serves, when it serves one. */
  readonly chain: string | undefined
  readonly stream: StreamName
  /** The line's position in its `Logs`, from 0, without gaps. */
  readonly sequence: number
  /** When the line was stored, in epoch milliseconds of the live clock. */
  readonly timestamp: number
  readonly line: string
}

/**
 * Checks whether a value is a `LogLine`.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isLogLine = (u: unknown): u is LogLine => Predicate.hasProperty(u, LogLineTypeId)

const LogLineProto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [LogLineTypeId]: LogLineTypeId,
  toJSON(this: LogLine) {
    return {
      _id: "LogLine",
      source: this.source,
      chain: this.chain,
      stream: this.stream,
      sequence: this.sequence,
      timestamp: this.timestamp,
      line: this.line
    }
  },
  [Hash.symbol](this: LogLine): number {
    return Hash.optimize(Hash.combine(Hash.string(`${this.source}/${this.chain}`), Hash.number(this.sequence)))
  },
  [Equal.symbol](this: LogLine, that: unknown): boolean {
    return isLogLine(that) && this.source === that.source && this.chain === that.chain
      && this.stream === that.stream && this.sequence === that.sequence && this.timestamp === that.timestamp
      && this.line === that.line
  }
}

const makeLogLine = (fields: Pick<LogLine, "source" | "chain" | "stream" | "sequence" | "timestamp" | "line">) =>
  Object.assign(Object.create(LogLineProto), fields) as LogLine

/**
 * The logs of one process: a buffer of its last lines and a live stream of new ones.
 *
 * @see {@link make} for creating one
 * @see {@link pump} for feeding it a process's output
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Logs extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: typeof TypeId
  readonly source: string
  readonly chain: string | undefined
  /** How many lines the buffer keeps. */
  readonly capacity: number
  /**
   * Replays the buffered lines, then follows new ones. Ends when the scope that created the logs closes.
   */
  readonly lines: Stream.Stream<LogLine>
}

/**
 * Checks whether a value is a `Logs`.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isLogs = (u: unknown): u is Logs => Predicate.hasProperty(u, TypeId)

interface State {
  readonly buffer: RingBuffer.RingBuffer<LogLine>
  readonly pubsub: PubSub.PubSub<LogLine>
  readonly lock: Semaphore.Semaphore
  readonly clock: Clock.Clock
  readonly redaction: Redaction.Redaction
  readonly maxLineLength: number
  next: number
}

const StateKey = "~devnet/effect/Logs/State"

const stateOf = (self: Logs): State => (self as unknown as { readonly [StateKey]: State })[StateKey]

const LogsProto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  toJSON(this: Logs) {
    return { _id: "Logs", source: this.source, chain: this.chain, capacity: this.capacity }
  }
}

/**
 * The number of lines a `Logs` keeps when `make` is given no `capacity`.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const Capacity: Context.Reference<number> = Context.Reference<number>("devnet/Logs/Capacity", {
  defaultValue: () => 2000
})

/**
 * The longest line a `Logs` stores; longer lines are cut and end with `…`.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const MaxLineLength: Context.Reference<number> = Context.Reference<number>("devnet/Logs/MaxLineLength", {
  defaultValue: () => 16_384
})

// A subscriber that falls this far behind loses its oldest unread lines instead of slowing the producer.
const subscriberBacklog = 1024

/**
 * Creates the logs of one process, owned by the current scope.
 *
 * **Details**
 *
 * The buffer stays readable with `tail` after the scope closes; only the live `lines` stream ends. Timestamps
 * come from the live clock, so they are real times even under `TestClock`.
 *
 * **Example** (Storing and reading lines)
 *
 * ```ts import.meta.vitest
 * import { Effect } from "effect"
 * import { Logs } from "devnet/effect"
 *
 * const program = Effect.gen(function*() {
 *   const logs = yield* Logs.make({ source: "anvil", capacity: 2 })
 *   yield* Logs.append(logs, "first")
 *   yield* Logs.append(logs, "second")
 *   yield* Logs.append(logs, "third")
 *   return yield* Logs.tailText(logs)
 * })
 *
 * await Effect.runPromise(Effect.scoped(program)) // => ["second", "third"]
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const make: (options: {
  readonly source: string
  readonly chain?: string | undefined
  readonly capacity?: number | undefined
  readonly redaction?: Redaction.Redaction | undefined
}) => Effect.Effect<Logs, never, Scope.Scope> = Effect.fnUntraced(function*(options) {
  const capacity = options.capacity ?? (yield* Capacity)
  const maxLineLength = yield* MaxLineLength
  const pubsub = yield* PubSub.sliding<LogLine>({ capacity: subscriberBacklog, replay: capacity })
  yield* Effect.addFinalizer(() => PubSub.shutdown(pubsub))

  const state: State = {
    buffer: RingBuffer.make(capacity),
    pubsub,
    lock: yield* Semaphore.make(1),
    clock: Clock.Clock.defaultValue(),
    redaction: options.redaction ?? Redaction.empty,
    maxLineLength,
    next: 0
  }

  const self = Object.create(LogsProto)
  self.source = options.source
  self.chain = options.chain
  self.capacity = capacity
  self.lines = Stream.fromPubSub(pubsub)
  self[StateKey] = state
  return self as Logs
})

const clean = (state: State, line: string) => {
  const safe = Redaction.text(state.redaction, stripAnsi(line))
  return safe.length > state.maxLineLength ? `${safe.slice(0, state.maxLineLength)}…` : safe
}

/**
 * Stores one line and publishes it to live subscribers.
 *
 * **Details**
 *
 * The line is stripped of terminal colours, redacted and truncated first. Appends are serialised, so sequence
 * numbers have no gaps and buffer order equals sequence order. `stream` defaults to `"system"`.
 *
 * @stability unstable
 * @category mutations
 * @since 0.0.1
 */
export const append: {
  (line: string, options?: { readonly stream?: StreamName | undefined }): (self: Logs) => Effect.Effect<void>
  (self: Logs, line: string, options?: { readonly stream?: StreamName | undefined }): Effect.Effect<void>
} = dual(
  (args) => isLogs(args[0]),
  (self: Logs, line: string, options?: { readonly stream?: StreamName | undefined }): Effect.Effect<void> => {
    const state = stateOf(self)
    return state.lock.withPermit(Effect.suspend(() => {
      const logLine = makeLogLine({
        source: self.source,
        chain: self.chain,
        stream: options?.stream ?? "system",
        sequence: state.next++,
        timestamp: state.clock.currentTimeMillisUnsafe(),
        line: clean(state, line)
      })
      state.buffer.push(logLine)
      return Effect.asVoid(PubSub.publish(state.pubsub, logLine))
    }))
  }
)

/**
 * Splits a process's output into lines and appends each, until the output ends.
 *
 * **Details**
 *
 * Lines are reassembled across chunk boundaries and `\r\n` endings; a final line without a newline is kept.
 * Run one `pump` per output stream, concurrently.
 *
 * **Example** (Pumping chunked output)
 *
 * ```ts import.meta.vitest
 * import { Effect, Stream } from "effect"
 * import { Logs } from "devnet/effect"
 *
 * const encoder = new TextEncoder()
 * const output = Stream.make(encoder.encode("Listen"), encoder.encode("ing on 127.0.0.1:8545\r\nready"))
 *
 * const program = Effect.gen(function*() {
 *   const logs = yield* Logs.make({ source: "anvil" })
 *   yield* Logs.pump(logs, output, { stream: "stdout" })
 *   return yield* Logs.tailText(logs)
 * })
 *
 * await Effect.runPromise(Effect.scoped(program)) // => ["Listening on 127.0.0.1:8545", "ready"]
 * ```
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const pump: {
  <E, R>(
    bytes: Stream.Stream<Uint8Array, E, R>,
    options: { readonly stream: "stdout" | "stderr" }
  ): (self: Logs) => Effect.Effect<void, E, R>
  <E, R>(
    self: Logs,
    bytes: Stream.Stream<Uint8Array, E, R>,
    options: { readonly stream: "stdout" | "stderr" }
  ): Effect.Effect<void, E, R>
} = dual(
  3,
  <E, R>(
    self: Logs,
    bytes: Stream.Stream<Uint8Array, E, R>,
    options: { readonly stream: "stdout" | "stderr" }
  ): Effect.Effect<void, E, R> =>
    bytes.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) => append(self, line, { stream: options.stream }))
    )
)

/**
 * Returns the last `count` stored lines, oldest first; all of them when `count` is omitted.
 *
 * **Details**
 *
 * Works after the owning scope closed, which is how a crashed process's output is reported.
 *
 * @stability unstable
 * @category getters
 * @since 0.0.1
 */
export const tail: {
  (count?: number): (self: Logs) => Effect.Effect<ReadonlyArray<LogLine>>
  (self: Logs, count?: number): Effect.Effect<ReadonlyArray<LogLine>>
} = dual(
  (args) => isLogs(args[0]),
  (self: Logs, count?: number): Effect.Effect<ReadonlyArray<LogLine>> =>
    Effect.sync(() => stateOf(self).buffer.last(count ?? self.capacity))
)

/**
 * Returns the text of the last `count` stored lines, oldest first.
 *
 * @see {@link tail} for the lines with their metadata
 *
 * @stability unstable
 * @category getters
 * @since 0.0.1
 */
export const tailText: {
  (count?: number): (self: Logs) => Effect.Effect<ReadonlyArray<string>>
  (self: Logs, count?: number): Effect.Effect<ReadonlyArray<string>>
} = dual(
  (args) => isLogs(args[0]),
  (self: Logs, count?: number): Effect.Effect<ReadonlyArray<string>> =>
    Effect.map(tail(self, count), (lines) => lines.map((logLine) => logLine.line))
)

/**
 * Interleaves the live lines of several logs, as they arrive.
 *
 * **When to use**
 *
 * Use to follow every process of a devnet in one stream.
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const merge = (logs: ReadonlyArray<Logs>): Stream.Stream<LogLine> =>
  Stream.mergeAll(logs.map((self) => self.lines), { concurrency: "unbounded" })
