# devnet/effect/Sidecar

Sidecars are the helper processes a devnet runs next to its chains: bundlers such as Alto and Rundler, databases,
explorers.

A sidecar declares its ports by name: `"allocate"` picks a free port before the start and passes it in the
arguments, `"discover"` reads the port from the process's listening line, and a number is a fixed port that must
be free. It shares the backend's supervision: logs, readiness raced against exit, crash reporting, pid files, and
the process group stopped when the scope closes. A `restartable` sidecar can be stopped and started again in
place.

```ts
import { Sidecar } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Guards](#guards) · [Layers](#layers) · [Models](#models) · [Services](#services)

## Constructors

### make

Since 0.0.1. Stability: unstable.

Builds a sidecar service from a launch primitive that starts one sidecar in the current scope.

**Details**

Ports are obtained before the launch (`"allocate"` holds its reservation until the scope closes, a fixed port is
checked) and passed to `command.args`; a `"discover"` port is read from the listening line. A child that fails
because its port is in use fails with `PortUnavailable` naming the port; the start is not retried.

**Gotchas**

Never call `run` inside the acquisition of `Effect.acquireRelease`.

```ts
declare function make(
  options: {
    readonly kind: Backend.Kind
    readonly launch: (
      spec: Spec,
      ports: Readonly<Record<string, Ports.Port>>
    ) => Effect.Effect<Backend.Raw, DevnetError.DevnetError, Scope.Scope>
  }
): Effect.Effect<Sidecar["Service"], never, HttpClient.HttpClient | Ports.Ports | FileSystem.FileSystem | Path.Path>
```

### restartable

Since 0.0.1. Stability: unstable.

Runs a sidecar that can be restarted, such as a bundler that must forget its mempool after a chain revert. The
current sidecar stops when the scope closes.

**Gotchas**

Allocated ports are allocated again on every start, so a restarted sidecar may listen on other ports; read them
from the handle `restart` returns.

```ts
declare function restartable(spec: Spec): Effect.Effect<Restartable, DevnetError.DevnetError, Sidecar | Scope.Scope>
```

## Guards

### isHandle

Since 0.0.1. Stability: unstable.

Checks whether a value is a sidecar `Handle`.

```ts
declare function isHandle(u: unknown): u is Handle
```

## Layers

### layerProcess

Since 0.0.1. Stability: unstable.

Provides a `Sidecar` service that runs sidecars as local processes, each in its own process group.

```ts
declare const layerProcess: Layer.Layer<
  Sidecar,
  never,
  ChildProcessSpawner.ChildProcessSpawner | HttpClient.HttpClient | Ports.Ports | FileSystem.FileSystem | Path.Path
>
```

## Models

### Handle

Since 0.0.1. Stability: unstable.

A running sidecar, valid until the scope that started it closes.

```ts
interface Handle extends Inspectable.Inspectable {
  readonly [HandleTypeId]: typeof HandleTypeId
  readonly kind: Backend.Kind
  readonly name: string
  readonly pid: number | undefined
  readonly ports: Readonly<Record<string, Ports.Port>>
  readonly endpoints: Readonly<Record<string, string>>
  readonly logs: Logs.Logs
  readonly exited: Effect.Effect<Readiness.Exited>
  readonly crashed: Effect.Effect<never, DevnetError.DevnetError>
  readonly memory: Effect.Effect<Option.Option<number>>
}
```

**Members**

- `crashed`: Fails with `ProcessCrashed` when the sidecar exits unexpectedly; never completes otherwise.

### PortMode

Since 0.0.1. Stability: unstable.

How a sidecar gets one of its ports: allocated before the start, discovered from its listening line, or fixed.

```ts
type PortMode = "allocate" | "discover" | number
```

### Restartable

Since 0.0.1. Stability: unstable.

A sidecar that can be stopped and started again in place.

```ts
interface Restartable {
  readonly current: Effect.Effect<Handle>
  readonly restart: Effect.Effect<Handle, DevnetError.DevnetError>
}
```

**Members**

- `current`: The running sidecar.
- `restart`: Stops the running sidecar and waits for it to exit, then starts a fresh one and waits until it is ready.

### Spec

Since 0.0.1. Stability: unstable.

How to run one sidecar.

```ts
interface Spec {
  readonly name: string
  readonly chain?: string | undefined
  readonly command: {
    readonly binary: Binary.Resolved | string
    readonly args: (ports: Readonly<Record<string, Ports.Port>>) => ReadonlyArray<string | Redacted.Redacted<string>>
    readonly env?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
    readonly cwd?: string | undefined
  }
  readonly ports: Readonly<Record<string, PortMode>>
  readonly endpoints: (ports: Readonly<Record<string, Ports.Port>>, host: string) => Readonly<Record<string, string>>
  readonly readiness: Readiness.Readiness
  readonly redaction?: Redaction.Redaction | undefined
  readonly labels?: Readonly<Record<string, string>> | undefined
  readonly cost?: number | undefined
  readonly image?: { readonly name: string; readonly tag: string } | undefined
}
```

**Members**

- `ports`: Port names and how each is obtained. At most one port can be `"discover"`.
- `endpoints`: Endpoint URLs by name, from the final ports and the host.
- `readiness`: Its endpoints are named as in `endpoints`.
- `cost`: Units of the `ResourceBudget` it holds while running; 1 by default.
- `image`: The container image a container sidecar runs.

## Services

### Sidecar

Since 0.0.1. Stability: unstable.

Service that runs sidecars.

```ts
class Sidecar extends Context.Service<Sidecar, {
  readonly kind: Backend.Kind
  /** Starts a sidecar and waits until it is ready; it stops when the scope closes. */
  readonly run: (spec: Spec) => Effect.Effect<Handle, DevnetError.DevnetError, Scope.Scope>
}>()("devnet/Sidecar") {}
```

**See also**

- [`layerProcess`](Sidecar.md#layerprocess) for local processes
