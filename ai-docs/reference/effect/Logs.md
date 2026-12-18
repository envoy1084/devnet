# devnet/effect/Logs

Line logs of the processes a devnet runs.

Every process (anvil, a bundler, a container) writes into its own `Logs`: output is split into whole lines,
stripped of terminal colours, redacted and truncated before it is stored. The last lines are kept in a buffer
that outlives the process, so a failing test can still attach what a crashed node printed, and live subscribers
follow new lines without ever slowing the process down.

```ts
import { Logs } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Combinators](#combinators) · [Constructors](#constructors) · [Getters](#getters) · [Guards](#guards) · [Models](#models) · [Mutations](#mutations) · [References](#references)

## Combinators

### merge

Since 0.0.1. Stability: unstable.

Interleaves the live lines of several logs, as they arrive.

**When to use**

Use to follow every process of a devnet in one stream.

```ts
declare function merge(logs: ReadonlyArray<Logs>): Stream.Stream<LogLine>
```

### pump

Since 0.0.1. Stability: unstable.

Splits a process's output into lines and appends each, until the output ends.

**Details**

Lines are reassembled across chunk boundaries and `\r\n` endings; a final line without a newline is kept.
Run one `pump` per output stream, concurrently.

```ts
declare function pump<E, R>(
  bytes: Stream.Stream<Uint8Array, E, R>,
  options: { readonly stream: "stdout" | "stderr" }
): (self: Logs) => Effect.Effect<void, E, R>
declare function pump<E, R>(
  self: Logs,
  bytes: Stream.Stream<Uint8Array, E, R>,
  options: { readonly stream: "stdout" | "stderr" }
): Effect.Effect<void, E, R>
```

**Example** (Pumping chunked output)

```ts
import { Logs } from "devnet/effect"
import { Effect, Stream } from "effect"

const encoder = new TextEncoder()
const output = Stream.make(encoder.encode("Listen"), encoder.encode("ing on 127.0.0.1:8545\r\nready"))

const program = Effect.gen(function*() {
  const logs = yield* Logs.make({ source: "anvil" })
  yield* Logs.pump(logs, output, { stream: "stdout" })
  return yield* Logs.tailText(logs)
})

await Effect.runPromise(Effect.scoped(program)) // => ["Listening on 127.0.0.1:8545", "ready"]
```

## Constructors

### make

Since 0.0.1. Stability: unstable.

Creates the logs of one process, owned by the current scope.

**Details**

The buffer stays readable with `tail` after the scope closes; only the live `lines` stream ends. Timestamps
come from the live clock, so they are real times even under `TestClock`.

```ts
declare function make(
  options: {
    readonly source: string
    readonly chain?: string | undefined
    readonly capacity?: number | undefined
    readonly redaction?: Redaction.Redaction | undefined
  }
): Effect.Effect<Logs, never, Scope.Scope>
```

**Example** (Storing and reading lines)

```ts
import { Logs } from "devnet/effect"
import { Effect } from "effect"

const program = Effect.gen(function*() {
  const logs = yield* Logs.make({ source: "anvil", capacity: 2 })
  yield* Logs.append(logs, "first")
  yield* Logs.append(logs, "second")
  yield* Logs.append(logs, "third")
  return yield* Logs.tailText(logs)
})

await Effect.runPromise(Effect.scoped(program)) // => ["second", "third"]
```

## Getters

### tail

Since 0.0.1. Stability: unstable.

Returns the last `count` stored lines, oldest first; all of them when `count` is omitted.

**Details**

Works after the owning scope closed, which is how a crashed process's output is reported.

```ts
declare function tail(count?: number): (self: Logs) => Effect.Effect<ReadonlyArray<LogLine>>
declare function tail(self: Logs, count?: number): Effect.Effect<ReadonlyArray<LogLine>>
```

### tailText

Since 0.0.1. Stability: unstable.

Returns the text of the last `count` stored lines, oldest first.

```ts
declare function tailText(count?: number): (self: Logs) => Effect.Effect<ReadonlyArray<string>>
declare function tailText(self: Logs, count?: number): Effect.Effect<ReadonlyArray<string>>
```

**See also**

- [`tail`](Logs.md#tail) for the lines with their metadata

## Guards

### isLogLine

Since 0.0.1. Stability: unstable.

Checks whether a value is a `LogLine`.

```ts
declare function isLogLine(u: unknown): u is LogLine
```

### isLogs

Since 0.0.1. Stability: unstable.

Checks whether a value is a `Logs`.

```ts
declare function isLogs(u: unknown): u is Logs
```

## Models

### LogLine

Since 0.0.1. Stability: unstable.

One line of a process's output, as stored: without terminal colours, redacted, and truncated to
`MaxLineLength`.

```ts
interface LogLine extends Equal.Equal, Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [LogLineTypeId]: typeof LogLineTypeId
  readonly source: string
  readonly chain: string | undefined
  readonly stream: StreamName
  readonly sequence: number
  readonly timestamp: number
  readonly line: string
}
```

**Members**

- `source`: The process that printed the line, such as `"anvil"` or `"alto"`.
- `chain`: The chain the process serves, when it serves one.
- `sequence`: The line's position in its `Logs`, from 0, without gaps.
- `timestamp`: When the line was stored, in epoch milliseconds of the live clock.

### Logs

Since 0.0.1. Stability: unstable.

The logs of one process: a buffer of its last lines and a live stream of new ones.

```ts
interface Logs extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: typeof TypeId
  readonly source: string
  readonly chain: string | undefined
  readonly capacity: number
  readonly lines: Stream.Stream<LogLine>
}
```

**Members**

- `capacity`: How many lines the buffer keeps.
- `lines`: Replays the buffered lines, then follows new ones. Ends when the scope that created the logs closes.

**See also**

- [`make`](Logs.md#make) for creating one
- [`pump`](Logs.md#pump) for feeding it a process's output

### StreamName

Since 0.0.1. Stability: unstable.

The stream a line came from: the process's `stdout` or `stderr`, or `system` for lines devnet writes itself.

```ts
type StreamName = "stdout" | "stderr" | "system"
```

## Mutations

### append

Since 0.0.1. Stability: unstable.

Stores one line and publishes it to live subscribers.

**Details**

The line is stripped of terminal colours, redacted and truncated first. Appends are serialised, so sequence
numbers have no gaps and buffer order equals sequence order. `stream` defaults to `"system"`.

```ts
declare function append(
  line: string,
  options?: { readonly stream?: StreamName | undefined }
): (self: Logs) => Effect.Effect<void>
declare function append(
  self: Logs,
  line: string,
  options?: { readonly stream?: StreamName | undefined }
): Effect.Effect<void>
```

## References

### Capacity

Since 0.0.1. Stability: unstable.

The number of lines a `Logs` keeps when `make` is given no `capacity`.

```ts
declare const Capacity: Context.Reference<number>
```

### MaxLineLength

Since 0.0.1. Stability: unstable.

The longest line a `Logs` stores; longer lines are cut and end with `…`.

```ts
declare const MaxLineLength: Context.Reference<number>
```
