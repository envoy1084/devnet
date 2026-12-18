# devnet/effect/Backend

Backends run the chain nodes of a devnet.

A backend starts one node from a `Spec` (binary, arguments, port, readiness check) and hands back a `NodeHandle`
that is valid until the starting scope closes. The process backend runs nodes as local processes; a container
backend runs them in Docker. Every backend shares the same supervision: output captured in `Logs` from the first
byte, readiness raced against the process's exit, crashes reported as `ProcessCrashed`, and the whole process
group stopped when the scope closes.

```ts
import { Backend } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Guards](#guards) · [Layers](#layers) · [Models](#models) · [References](#references) · [Services](#services) · [Utils](#utils)

## Constructors

### make

Since 0.0.1. Stability: unstable.

Builds a backend from a launch primitive that starts one node in the current scope.

**Details**

`start` holds the node's cost in the `ResourceBudget`, captures its output in `Logs`, checks a fixed port or
discovers the bound port from the listening line, waits for the readiness check while racing the node's exit,
and returns a handle. A failure, a timeout or an interruption closes the scope, which stops the node.

**Gotchas**

- Never call `start` inside the acquisition of `Effect.acquireRelease`: acquisitions cannot be interrupted, so a
  timeout could not stop a hung start.
- A handle is valid only inside the scope that started it.

```ts
declare function make(
  options: {
    readonly kind: Kind
    readonly supports: (engine: string) => boolean
    readonly launch: (spec: Spec) => Effect.Effect<Raw, DevnetError.DevnetError, Scope.Scope>
  }
): Effect.Effect<Backend["Service"], never, HttpClient.HttpClient | Ports.Ports | FileSystem.FileSystem | Path.Path>
```

### prewarm

Since 0.0.1. Stability: unstable.

Starts `size` nodes of a spec in the background and hands them out ready, so a test gets a fresh chain without
waiting for its start.

**Details**

Starts run concurrently within the `ResourceBudget`. With `refill` (the default), every `take` starts a
replacement. Closing the pool's scope stops the nodes nobody took; taken nodes live until their taker's scope
closes.

**Gotchas**

Ready nodes hold their cost in the budget while they wait, so a pool larger than the budget fills only as nodes
are taken and released.

```ts
declare function prewarm(
  spec: Spec,
  options: { readonly size: number; readonly refill?: boolean | undefined }
): Effect.Effect<Warm, never, Backend | Scope.Scope>
```

**Example** (A fresh anvil per test)

```ts
import { Backend } from "devnet/effect"
import { Effect } from "effect"

declare const spec: Backend.Spec

const program = Effect.gen(function*() {
  const pool = yield* Backend.prewarm(spec, { size: 4 })
  const node = yield* Effect.scoped(pool.take)
  return node.rpcUrl
})
```

## Guards

### isNodeHandle

Since 0.0.1. Stability: unstable.

Checks whether a value is a `NodeHandle`.

```ts
declare function isNodeHandle(u: unknown): u is NodeHandle
```

## Layers

### layerProcess

Since 0.0.1. Stability: unstable.

Provides a `Backend` that runs anvil as local processes, each in its own process group.

**Details**

Building the layer sweeps processes orphaned by an earlier run in the background, unless `SweepOnStart` is
`false`.

```ts
declare const layerProcess: Layer.Layer<
  Backend,
  never,
  ChildProcessSpawner.ChildProcessSpawner | HttpClient.HttpClient | Ports.Ports | FileSystem.FileSystem | Path.Path
>
```

## Models

### Kind

Since 0.0.1. Stability: unstable.

The kind of a backend: `"process"` runs local processes, `"container"` runs Docker containers.

```ts
type Kind = "process" | "container" | (string & {})
```

### NodeHandle

Since 0.0.1. Stability: unstable.

A running chain node, valid until the scope that started it closes.

```ts
interface NodeHandle extends Inspectable.Inspectable {
  readonly [NodeHandleTypeId]: typeof NodeHandleTypeId
  readonly kind: Kind
  readonly name: string
  readonly chain: string
  readonly pid: number | undefined
  readonly port: number
  readonly rpcUrl: string
  readonly wsUrl: string
  readonly logs: Logs.Logs
  readonly argv: ReadonlyArray<string>
  readonly startedAt: number
  readonly exited: Effect.Effect<Readiness.Exited>
  readonly crashed: Effect.Effect<never, DevnetError.DevnetError>
  readonly isRunning: Effect.Effect<boolean>
  readonly memory: Effect.Effect<Option.Option<number>>
}
```

**Members**

- `argv`: The command line with secrets redacted, for manifests and errors.
- `startedAt`: When the node was started, in epoch milliseconds.
- `exited`: Completes when the node exits for any reason, including teardown.
- `crashed`: Fails with `ProcessCrashed` when the node exits unexpectedly; never completes otherwise.
- `memory`: Resident memory in bytes; none when the platform cannot tell.

### Raw

Since 0.0.1. Stability: unstable.

What a launch primitive returns: the process's output streams, its exit, and probes. `make` derives the rest.

```ts
interface Raw {
  readonly pid: number | undefined
  readonly stdout: Stream.Stream<Uint8Array, unknown>
  readonly stderr: Stream.Stream<Uint8Array, unknown>
  readonly exit: Effect.Effect<Readiness.Exited>
  readonly isRunning: Effect.Effect<boolean>
  readonly memory: Effect.Effect<Option.Option<number>>
  readonly listening?: Ports.Listening | undefined
}
```

**Members**

- `exit`: Completes, never fails, when the process exits for any reason.
- `listening`: Where the node listens when the launch already knows, such as a container's published port.

### Ref

Since 0.0.1. Stability: unstable.

Which backend runs a chain, carried as data by its declaration, such as `ethereum({ backend: Container.anvil() })`.
A chain without one runs on the default backend (local processes).

```ts
interface Ref {
  readonly _tag: "BackendRef"
  readonly kind: Kind
  readonly engine: "anvil" | (string & {})
  readonly image?: string | undefined
  readonly chainId?: number | undefined
  readonly args?: ReadonlyArray<string> | undefined
  readonly init?: boolean | undefined
}
```

**Members**

- `engine`: The node software the backend runs, such as `"anvil"`.
- `image`: The image of a container backend, pinned by digest.
- `chainId`: The chain id an engine always runs, such as 1337 for the real Tempo node; the chain's own otherwise.
- `args`: The engine's command line, for engines other than anvil, whose arguments devnet does not build.
- `init`: Whether devnet prepares the node after it starts, for engines that need it (nitro's chain owner).

### Spec

Since 0.0.1. Stability: unstable.

How to start one chain node, independent of the backend.

```ts
interface Spec {
  readonly engine: "anvil" | (string & {})
  readonly name: string
  readonly chain: string
  readonly binary: Binary.Resolved
  readonly args: ReadonlyArray<string | Redacted.Redacted<string>>
  readonly env?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
  readonly cwd?: string | undefined
  readonly port: { readonly _tag: "Discover" } | { readonly _tag: "Fixed"; readonly port: number }
  readonly readiness: Readiness.Readiness
  readonly redaction?: Redaction.Redaction | undefined
  readonly labels?: Readonly<Record<string, string>> | undefined
  readonly cost?: number | undefined
  readonly backend?: Ref | undefined
}
```

**Members**

- `engine`: The node software, such as `"anvil"`; a backend only starts engines it supports.
- `name`: The process name in logs, errors and pid files.
- `chain`: The chain the node serves.
- `port`: `Discover` reads the port from the node's listening line; `Fixed` checks the port is free first.
- `redaction`: Secrets to keep out of the node's logs and errors, such as a fork URL.
- `cost`: Units of the `ResourceBudget` the node holds while it runs; 1 by default.
- `backend`: The backend the chain asked for; none runs it on the default one.

### SweepReport

Since 0.0.1. Stability: unstable.

What `sweep` did: processes killed, pid files removed because their process was already gone, and processes
left alone with the reason.

```ts
interface SweepReport {
  readonly killed: ReadonlyArray<{ readonly pid: number; readonly name: string; readonly session: string }>
  readonly removed: ReadonlyArray<string>
  readonly skipped: ReadonlyArray<{
    readonly pid: number
    readonly reason: "OwnerAlive" | "CommandMismatch" | "InvalidRecord" | "UnsupportedPlatform"
  }>
}
```

### Warm

Since 0.0.1. Stability: unstable.

A pool of ready nodes started ahead of use.

```ts
interface Warm {
  readonly take: Effect.Effect<NodeHandle, DevnetError.DevnetError, Scope.Scope>
  readonly ready: Effect.Effect<number>
  readonly filled: Effect.Effect<void>
}
```

**Members**

- `take`: Takes a ready node, waiting while none is ready. The node then belongs to the caller's scope. A start that
  failed in the background fails here, so a failure is never lost.
- `ready`: How many started nodes wait to be taken; a failed start counts until it is taken.
- `filled`: Completes when every start of the first batch has finished, ready or failed.

## References

### ForceKillAfter

Since 0.0.1. Stability: unstable.

How long a stopping process gets between `SIGTERM` and `SIGKILL`; 5 seconds by default, enough for anvil to
write its state dump.

```ts
declare const ForceKillAfter: Context.Reference<Duration.Input>
```

### StateDirectory

Since 0.0.1. Stability: unstable.

Where pid files are written. `undefined` reads `DEVNET_STATE_DIR`, else `<tmpdir>/devnet-<uid>`.

```ts
declare const StateDirectory: Context.Reference<string | undefined>
```

### SweepOnStart

Since 0.0.1. Stability: unstable.

Whether `layerProcess` sweeps orphaned processes when it is built; `true` by default.

```ts
declare const SweepOnStart: Context.Reference<boolean>
```

## Services

### Backend

Since 0.0.1. Stability: unstable.

Service that starts chain nodes.

```ts
class Backend extends Context.Service<Backend, {
  readonly kind: Kind
  /** Whether this backend can start nodes of an engine. */
  readonly supports: (engine: string) => boolean
  /** Starts a node and waits until it is ready; the node stops when the scope closes. */
  readonly start: (spec: Spec) => Effect.Effect<NodeHandle, DevnetError.DevnetError, Scope.Scope>
}>()("devnet/Backend") {}
```

**See also**

- [`layerProcess`](Backend.md#layerprocess) for local processes

## Utils

### sweep

Since 0.0.1. Stability: unstable.

Stops processes whose owning program died without stopping them, such as after a `SIGKILL`, and removes their
pid files.

**Details**

Every started process has a pid file in `StateDirectory`. A process is swept only when its owner is gone and its
command line still starts with the recorded binary, which guards against a reused pid. It gets `SIGTERM`, then
`SIGKILL` after `ForceKillAfter`. `dryRun` reports without killing or removing anything.

**Gotchas**

On Windows processes are reported as skipped and their pid files are kept.

```ts
declare function sweep(
  options?: { readonly dryRun?: boolean | undefined }
): Effect.Effect<
  SweepReport,
  DevnetError.DevnetError,
  FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
>
```
