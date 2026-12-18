# devnet/docker

Containers, stacks and compose projects behind Promises, on the Docker Engine of this machine.

**Example** (A database for a test file)

```ts
import { postgres, startContainer } from "devnet/docker"

const db = postgres()
await using running = await startContainer(db)
const url = `postgres://postgres:${db.password}@127.0.0.1:${running.ports.postgres.port}/devnet`
```

```ts
import { … } from "devnet/docker"
```

Since 0.0.1. Stability: experimental.

[API reference](README.md) · [Guides](../README.md) · [Cleanup](#cleanup) · [Declarations](#declarations) · [Models](#models) · [Running](#running) · [Utils](#utils)

## Cleanup

### sweep

Since 0.0.1. Stability: experimental.

Removes Docker resources earlier devnet runs left behind (`Docker.sweep` in `devnet/effect`).

```ts
declare function sweep(options?: DockerOptions & Docker.SweepOptions): Promise<Docker.SweepReport>
```

## Declarations

### anvil

Since 0.0.1. Stability: experimental.

anvil in a container as a chain backend: `ethereum({ backend: anvil() })`.

```ts
declare function anvil(options?: { readonly image?: string | undefined }): Ref
```

### compose

Since 0.0.1. Stability: experimental.

Declares a compose project (`Compose.make` in `devnet/effect`).

```ts
declare function compose<const Id extends string, const Ports extends string = never>(
  identifier: Id,
  options: Compose.Options<Ports>
): Compose.Compose<Id, Ports>
```

### container

Since 0.0.1. Stability: experimental.

Declares a container (`Container.make` in `devnet/effect`).

```ts
declare function container<const Ports extends string = never>(
  options: Container.Options<Ports>
): Container.Container<Ports>
```

### nitroDevnode

Since 0.0.1. Stability: experimental.

Arbitrum Nitro in dev mode as a chain backend: `custom({ backend: nitroDevnode() })`.

```ts
declare function nitroDevnode(options?: Container.NitroDevnodeOptions): Ref
```

### otterscan

Since 0.0.1. Stability: experimental.

Otterscan pointed at a chain's URL (`Container.otterscan`).

```ts
declare function otterscan(
  options: { readonly rpcUrl: string; readonly image?: string | undefined; readonly name?: string | undefined }
): Container.Container<"http">
```

### postgres

Since 0.0.1. Stability: experimental.

A Postgres server for tests (`Container.postgres`).

```ts
declare function postgres(
  options?: Container.PostgresOptions
): Container.Container<"postgres"> & { readonly password: string }
```

### stack

Since 0.0.1. Stability: experimental.

Declares a stack (`Stack.make` in `devnet/effect`).

```ts
declare function stack<
  const Id extends string,
  const Services extends Readonly<Record<string, Container.Container<any>>>
>(
  identifier: Id,
  options: {
    readonly services: Services
    readonly dependsOn?: Stack.DependsOn<Services> | undefined
    readonly env?: Stack.Env<Services> | undefined
  }
): Stack.Stack<Id, Services>
```

### tempoNode

Since 0.0.1. Stability: experimental.

The real Tempo node as a chain backend: `tempo({ backend: tempoNode() })`.

```ts
declare function tempoNode(options?: Container.TempoNodeOptions): Ref
```

## Models

### ComposeHandle

Since 0.0.1. Stability: experimental.

A running compose project. `stop()` (or leaving an `await using` block) takes it down with its volumes.

```ts
interface ComposeHandle<Ports extends string> extends AsyncDisposable {
  readonly project: string
  readonly ports: Compose.Handle<Ports>["ports"]
  readonly logs: (options?: CallOptions) => AsyncIterable<Logs.LogLine>
  readonly stop: () => Promise<void>
}
```

### ContainerHandle

Since 0.0.1. Stability: experimental.

A running container. `stop()` (or leaving an `await using` block) stops and removes it.

```ts
interface ContainerHandle<Ports extends string> extends AsyncDisposable {
  readonly id: string
  readonly name: string
  readonly ports: Container.Handle<Ports>["ports"]
  readonly internal: Container.Handle<Ports>["internal"]
  readonly logs: (options?: CallOptions) => AsyncIterable<Logs.LogLine>
  readonly exited: (options?: CallOptions) => Promise<number>
  readonly stop: () => Promise<void>
}
```

**Members**

- `logs`: Its output, replayed then followed, until it stops.
- `exited`: Its exit code, once it is no longer running.

### DockerOptions

Since 0.0.1. Stability: experimental.

Where the Engine is, and cancelling a start.

```ts
interface DockerOptions {
  readonly socket?: string | undefined
  readonly signal?: AbortSignal | undefined
}
```

**Members**

- `socket`: The Engine's unix socket; discovered by default (`DOCKER_HOST`, the docker context, the usual runtimes).
- `signal`: Cancels the start only: it rejects with `signal.reason` and removes what had started.

### StackHandle

Since 0.0.1. Stability: experimental.

A running stack. `stop()` (or leaving an `await using` block) stops its services in reverse order.

```ts
interface StackHandle<S extends Stack.Any> extends AsyncDisposable {
  readonly network: string
  readonly services: {
    readonly [K in keyof S["services"]]: Omit<
      ContainerHandle<Stack.PortsOf<S["services"][K]>>,
      "stop" | typeof Symbol.asyncDispose
    >
  }
  readonly logs: (options?: CallOptions) => AsyncIterable<Logs.LogLine>
  readonly stop: () => Promise<void>
}
```

**Members**

- `logs`: Every service's output, merged.

## Running

### startCompose

Since 0.0.1. Stability: experimental.

Starts a compose project and resolves once its services are up (`Compose.run` in `devnet/effect`).

```ts
declare function startCompose<Id extends string, Ports extends string>(
  self: Compose.Compose<Id, Ports>,
  options?: DockerOptions
): Promise<ComposeHandle<Ports>>
```

### startContainer

Since 0.0.1. Stability: experimental.

Runs a container and resolves once it is ready (`Container.run` in `devnet/effect`).

```ts
declare function startContainer<Ports extends string>(
  self: Container.Container<Ports>,
  options?: DockerOptions
): Promise<ContainerHandle<Ports>>
```

### startStack

Since 0.0.1. Stability: experimental.

Runs a stack and resolves once every service is ready (`Stack.run` in `devnet/effect`).

```ts
declare function startStack<S extends Stack.Any>(self: S, options?: DockerOptions): Promise<StackHandle<S>>
```

## Utils

### dockerInfo

Since 0.0.1. Stability: experimental.

The Engine devnet talks to: its socket, version and runtime.

```ts
declare function dockerInfo(options?: DockerOptions): Promise<Docker.Info & { readonly socket: string }>
```
