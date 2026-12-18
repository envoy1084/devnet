# devnet/effect/Readiness

Checks that decide when a started process is ready.

A readiness check is data: a log line to wait for, a JSON-RPC method or HTTP path that must answer, a custom
check, or `all` / `any` of those. `run` waits for it while racing the process's exit, so a crash fails at once
with the process's last output instead of waiting out the timeout, and bounds the wait with a wall-clock
timeout that ignores `TestClock`.

```ts
import { Readiness } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Combinators](#combinators) · [Constructors](#constructors) · [Guards](#guards) · [Models](#models) · [References](#references) · [Utils](#utils)

## Combinators

### all

Since 0.0.1. Stability: unstable.

Creates a check that is ready when every given check is.

```ts
declare function all(checks_0: Readiness, ...checks: Readiness[]): All
```

### any

Since 0.0.1. Stability: unstable.

Creates a check that is ready when any given check is.

```ts
declare function any(checks_0: Readiness, ...checks: Readiness[]): Any
```

### run

Since 0.0.1. Stability: unstable.

Waits until a check is ready, failing at once if the process exits first.

**Details**

- A process exit during the wait fails with `ProcessCrashed`, carrying the last 50 output lines.
- When the timeout (`Timeout`, 30 seconds by default) passes first, it fails with `StartupTimeout`, naming the
  check and carrying the last 50 output lines.
- The whole wait runs on the live clock, so it makes progress inside `it.effect` under `TestClock`.

**Gotchas**

Do not run it inside the acquisition of `Effect.acquireRelease`, which is uninterruptible: the timeout could not
interrupt it.

```ts
declare function run(
  target: Target,
  options?: { readonly timeout?: Duration.Input | undefined }
): (self: Readiness) => Effect.Effect<void, DevnetError.DevnetError, HttpClient.HttpClient>
declare function run(
  self: Readiness,
  target: Target,
  options?: { readonly timeout?: Duration.Input | undefined }
): Effect.Effect<void, DevnetError.DevnetError, HttpClient.HttpClient>
```

## Constructors

### custom

Since 0.0.1. Stability: unstable.

Creates a check from an effect. Its failure is final.

**When to use**

Use when the other checks cannot express the condition, such as a node that must report the expected
hardfork.

```ts
declare function custom(name: string, check: Custom["check"]): Custom
```

### http

Since 0.0.1. Stability: unstable.

Creates a check that polls an HTTP path until it answers with `status` (200 by default).

```ts
declare function http(
  options: { readonly endpoint?: string | undefined; readonly path: string; readonly status?: number | undefined }
): Http
```

### logLine

Since 0.0.1. Stability: unstable.

Creates a check that waits for an output line matching `pattern`, on any stream unless `stream` says otherwise.

**Details**

Lines printed before the check started count: the logs replay their buffer.

```ts
declare function logLine(
  pattern: RegExp | string,
  options?: { readonly stream?: "stdout" | "stderr" | "any" | undefined }
): LogLine
```

### rpc

Since 0.0.1. Stability: unstable.

Creates a check that polls a JSON-RPC method (`eth_chainId` by default) on an endpoint (`"rpc"` by default)
until it returns a result that `expect` accepts.

```ts
declare function rpc(
  options?: {
    readonly endpoint?: string | undefined
    readonly method?: string | undefined
    readonly params?: ReadonlyArray<unknown> | undefined
    readonly expect?: ((result: unknown) => boolean) | undefined
  }
): Rpc
```

## Guards

### isReadiness

Since 0.0.1. Stability: unstable.

Checks whether a value is a readiness check.

```ts
declare function isReadiness(u: unknown): u is Readiness
```

## Models

### All

Since 0.0.1. Stability: unstable.

Ready when every check is ready; the checks run concurrently.

```ts
interface All extends Pipeable.Pipeable {
  readonly [TypeId]: typeof TypeId
  readonly _tag: "All"
  readonly checks: NonEmptyReadonlyArray<Readiness>
}
```

### Any

Since 0.0.1. Stability: unstable.

Ready as soon as one check is ready.

```ts
interface Any extends Pipeable.Pipeable {
  readonly [TypeId]: typeof TypeId
  readonly _tag: "Any"
  readonly checks: NonEmptyReadonlyArray<Readiness>
}
```

### Custom

Since 0.0.1. Stability: unstable.

A check written as an effect. Its failure is final: the process is reported as never becoming ready.

```ts
interface Custom extends Pipeable.Pipeable {
  readonly [TypeId]: typeof TypeId
  readonly _tag: "Custom"
  readonly name: string
  readonly check: (target: Target) => Effect.Effect<void, DevnetError.DevnetError>
}
```

### Exited

Since 0.0.1. Stability: unstable.

How a process ended: its exit code, or the signal that killed it.

```ts
interface Exited {
  readonly pid: number | undefined
  readonly exitCode: number | undefined
  readonly signal: string | undefined
}
```

### Http

Since 0.0.1. Stability: unstable.

Polls an HTTP path until it answers with `status`.

```ts
interface Http extends Pipeable.Pipeable {
  readonly [TypeId]: typeof TypeId
  readonly _tag: "Http"
  readonly endpoint: string
  readonly path: string
  readonly status: number
}
```

### LogLine

Since 0.0.1. Stability: unstable.

Waits for a line matching `pattern` on one of the process's output streams.

```ts
interface LogLine extends Pipeable.Pipeable {
  readonly [TypeId]: typeof TypeId
  readonly _tag: "LogLine"
  readonly pattern: RegExp
  readonly stream: "stdout" | "stderr" | "any"
}
```

### Readiness

Since 0.0.1. Stability: unstable.

Any readiness check.

```ts
type Readiness = LogLine | Rpc | Http | All | Any | Custom
```

### Rpc

Since 0.0.1. Stability: unstable.

Polls a JSON-RPC method until it returns a result that `expect` accepts.

```ts
interface Rpc extends Pipeable.Pipeable {
  readonly [TypeId]: typeof TypeId
  readonly _tag: "Rpc"
  readonly endpoint: string
  readonly method: string
  readonly params: ReadonlyArray<unknown>
  readonly expect: ((result: unknown) => boolean) | undefined
}
```

**Members**

- `endpoint`: The name of the target's endpoint to call.

### Target

Since 0.0.1. Stability: unstable.

The process a check runs against.

```ts
interface Target {
  readonly process: string
  readonly chain: string | undefined
  readonly logs: Logs.Logs
  readonly endpoint: (name: string) => Effect.Effect<string, DevnetError.DevnetError>
  readonly exited: Effect.Effect<Exited>
}
```

**Members**

- `process`: The process's name in messages, such as `"anvil"`.
- `endpoint`: The URL of a named endpoint (`"rpc"` by default). It may wait, so that a port read from a log line can feed
  `rpc` and `http` checks.
- `exited`: Completes when the process exits, for any reason.

## References

### PollInterval

Since 0.0.1. Stability: unstable.

How long `rpc` and `http` checks wait between attempts.

```ts
declare const PollInterval: Context.Reference<Duration.Input>
```

### Timeout

Since 0.0.1. Stability: unstable.

How long `run` waits by default before failing with `StartupTimeout`.

```ts
declare const Timeout: Context.Reference<Duration.Input>
```

## Utils

### describe

Since 0.0.1. Stability: unstable.

Returns a short description of a check, as `StartupTimeout` messages show it.

```ts
declare function describe(self: Readiness): string
```

**Example** (Describing a nested check)

```ts
import { Readiness } from "devnet/effect"

const check = Readiness.all(Readiness.logLine(/Listening on/), Readiness.rpc())
Readiness.describe(check) // => "all(log /Listening on/, rpc eth_chainId)"
```
