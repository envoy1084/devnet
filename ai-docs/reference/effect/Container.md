# devnet/effect/Container

Containers as data, run in a scope.

A `Container` declares an image, its named ports and how to tell it is ready. `run` pulls the image, starts the
container with every port published on `127.0.0.1`, streams its output into `Logs`, and waits until it is ready
while racing its exit and a startup timeout. Closing the scope stops and removes it, with its volumes.

Chains and sidecars run in containers through `layerBackend` and `layerSidecar`, which route the specs that ask
for a container and leave the rest to the process backend.

```ts
import { Container } from "devnet/effect"
```

Since 0.0.1. Stability: experimental.

[API reference](../README.md) · [Guides](../../README.md) · [Backends](#backends) · [Constants](#constants) · [Constructors](#constructors) · [Guards](#guards) · [Layers](#layers) · [Models](#models) · [Readiness](#readiness-1) · [Running](#running) · [Services](#services)

## Backends

### anvil

Since 0.0.1. Stability: experimental.

Runs a chain's anvil in a container (Foundry's image, pinned) instead of a local process.

**Details**

The chain's instance directory is mounted at the same path, so state files and the accounts file are shared
with devnet. devnet still probes the local anvil binary for the flags it supports.

```ts
declare function anvil(options?: { readonly image?: string | undefined }): Backend.Ref
```

**Example** (An ethereum chain in a container)

```ts
import { Chain, Container } from "devnet/effect"

const l1 = Chain.ethereum({ backend: Container.anvil() })
```

### nitroDevnode

Since 0.0.1. Stability: experimental.

Runs an Arbitrum chain on Nitro in dev mode in a container (chain id 412346), as `nitro-devnode` does.

**Details**

The chain's one account is Nitro's published dev key, funded at genesis. There is no L1.

**Gotchas**

Nitro has no anvil cheats or snapshots: `setBalance`, `snapshot` and the like fail with `Unsupported`.

```ts
declare function nitroDevnode(options?: NitroDevnodeOptions): Backend.Ref
```

**Example** (An Arbitrum dev chain)

```ts
import { Chain, Container } from "devnet/effect"

const arbitrum = Chain.custom({ backend: Container.nitroDevnode() })
```

### tempoNode

Since 0.0.1. Stability: experimental.

Runs a Tempo chain on the real Tempo node in a container, for checks against the node itself rather than
anvil's emulation.

**Details**

The node runs chain id 1337 at hardfork T15 in dev mode, with anvil's first ten accounts funded and a faucet on
the fee tokens, so `fundFeeToken` works through `tempo_fundAddress`.

**Gotchas**

The node stamps blocks with its own clock and has no anvil cheats or snapshots: `setBalance`, `snapshot`,
`devnet.clock` and the like fail with `Unsupported`. A devnet that uses it isolates tests per file.

```ts
declare function tempoNode(options?: TempoNodeOptions): Backend.Ref
```

**Example** (The real Tempo node)

```ts
import { Chain, Container } from "devnet/effect"

const tempo = Chain.tempo({ backend: Container.tempoNode() })
```

## Constants

### rundlerImage

Since 0.0.1. Stability: experimental.

The pinned Rundler image, for running the Rundler bundler in a container.

```ts
declare const rundlerImage: string
```

## Constructors

### make

Since 0.0.1. Stability: experimental.

Declares a container. Nothing runs until `run`.

```ts
declare function make<const Ports extends string = never>(options: Options<Ports>): Container<Ports>
```

**Example** (A static web server)

```ts
import { Container } from "devnet/effect"

const web = Container.make({
  name: "web",
  image: "busybox:1.37.0",
  command: ["httpd", "-f", "-p", "8080"],
  ports: { http: 8080 },
  readiness: Container.http("http", { status: 404 })
})
```

## Guards

### isContainer

Since 0.0.1. Stability: experimental.

Checks whether a value is a `Container`.

```ts
declare function isContainer(u: unknown): u is Container
```

## Layers

### layerBackend

Since 0.0.1. Stability: experimental.

A `Backend` that starts the chains whose declaration asks for a container (`Container.anvil()`,
`tempoNode()`, `nitroDevnode()`) in Docker, and hands every other chain to the backend it is built on.

```ts
declare const layerBackend: Layer.Layer<
  Backend.Backend,
  never,
  Backend.Backend | Docker.Docker | HttpClient.HttpClient | Ports.Ports | FileSystem.FileSystem | Path.Path
>
```

**Example** (Containers on top of local processes)

```ts
import { Backend, Container } from "devnet/effect"
import { Layer } from "effect"

const backends = Container.layerBackend.pipe(Layer.provide(Backend.layerProcess))
```

### layerSidecar

Since 0.0.1. Stability: experimental.

A `Sidecar` service that runs sidecars with an `image` (or those `select` picks) as containers, and every other
one on the service it is built on.

**Details**

A container sidecar declares its ports as container port numbers; `command.args` receives them, and `endpoints`
receives the ports published on `127.0.0.1`. A string `command.binary` becomes the entrypoint; a resolved binary
keeps the image's own.

```ts
declare function layerSidecar(
  options?: { readonly select?: ((spec: Sidecar.Spec) => boolean) | undefined }
): Layer.Layer<Sidecar.Sidecar, never, Sidecar.Sidecar | Docker.Docker | HttpClient.HttpClient>
```

## Models

### Container

Since 0.0.1. Stability: experimental.

A container declaration: data, started by `run`.

```ts
interface Container<Ports extends string = string> extends Pipeable.Pipeable, Omit<Options<Ports>, "ports"> {
  readonly [TypeId]: typeof TypeId
  readonly ports: Readonly<Record<Ports, number>>
}
```

### Handle

Since 0.0.1. Stability: experimental.

A running container, valid until the scope that ran it closes.

```ts
interface Handle<Ports extends string> {
  readonly id: string
  readonly name: string
  readonly ports: Readonly<
    Record<Ports, { readonly host: "127.0.0.1"; readonly port: number; readonly url: string }>
  >
  readonly internal: Readonly<Record<Ports, string>>
  readonly logs: Logs.Logs
  readonly exited: Effect.Effect<number, DevnetError.DevnetError>
}
```

**Members**

- `ports`: Each named port as published on the host.
- `internal`: Each named port as other containers of its network reach it: `http://<name>:<port>`.
- `logs`: Its output, kept after it stops.
- `exited`: Its exit code once it is no longer running.

### Healthcheck

Since 0.0.1. Stability: experimental.

A container's own health check, as the Engine runs it.

```ts
interface Healthcheck {
  readonly test: ReadonlyArray<string>
  readonly interval?: Duration.Input | undefined
  readonly timeout?: Duration.Input | undefined
  readonly retries?: number | undefined
  readonly startPeriod?: Duration.Input | undefined
}
```

**Members**

- `test`: Such as `["CMD", "pg_isready"]` or `["CMD-SHELL", "wget -q -O- localhost"]`.

### NitroDevnodeOptions

Since 0.0.1. Stability: experimental.

The options of `nitroDevnode`.

```ts
interface NitroDevnodeOptions {
  readonly image?: string | undefined
  readonly chainOwner?: boolean | undefined
}
```

**Members**

- `image`: The image; the pinned Nitro release by default.
- `chainOwner`: Prepares the chain as `nitro-devnode` does: the dev key becomes a chain owner, the L1 price is 0 and the CREATE2
  factory is deployed. `true` by default.

### Options

Since 0.0.1. Stability: experimental.

What `make` takes.

```ts
interface Options<Ports extends string> {
  readonly name: string
  readonly image: string
  readonly command?: ReadonlyArray<string> | undefined
  readonly entrypoint?: ReadonlyArray<string> | undefined
  readonly env?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
  readonly ports?: Readonly<Record<Ports, number>> | undefined
  readonly readiness?: Readiness<NoInfer<Ports>> | undefined
  readonly healthcheck?: Healthcheck | undefined
  readonly tmpfs?: Readonly<Record<string, string>> | undefined
  readonly volumes?: Readonly<Record<string, "anonymous" | "named">> | undefined
  readonly files?: Readonly<Record<string, string | Uint8Array>> | undefined
  readonly hostAccess?: boolean | undefined
  readonly user?: string | undefined
  readonly pull?: "missing" | "always" | "never" | undefined
  readonly auth?: Docker.RegistryAuth | undefined
  readonly stopTimeout?: Duration.Input | undefined
  readonly startupTimeout?: Duration.Input | undefined
  readonly platform?: string | undefined
}
```

**Members**

- `name`: The log source, the label and, inside a stack, the network alias.
- `image`: `name:tag@sha256:…`; pinning by digest is recommended.
- `ports`: Port name → container tcp port; each is published on a free port of `127.0.0.1`.
- `readiness`: `healthy` with a `healthcheck`, else ready once started.
- `volumes`: Container path → an anonymous volume, or a named one; both are removed with the container.
- `files`: Container path → contents, copied in before the container starts.
- `hostAccess`: Maps `host.docker.internal` to the host; `true` by default.
- `pull`: When to pull: `"missing"` by default.
- `stopTimeout`: How long a stop waits between `SIGTERM` and `SIGKILL`; 5 seconds by default.
- `startupTimeout`: How long readiness may take; 60 seconds by default.

### PostgresOptions

Since 0.0.1. Stability: experimental.

The options of `postgres`.

```ts
interface PostgresOptions {
  readonly image?: string | undefined
  readonly database?: string | undefined
  readonly name?: string | undefined
}
```

**Members**

- `image`: The image; the pinned `postgres:17-alpine` by default.
- `database`: The database created at start; `"devnet"` by default. Lowercase letters, digits and `_`.
- `name`: The container's name in logs and labels, and its alias in a stack; `"postgres"` by default.

### Readiness

Since 0.0.1. Stability: experimental.

When a started container counts as ready; the port names it reads are checked against the container's.

```ts
interface Readiness<out Ports extends string = never> extends Pipeable.Pipeable {
  readonly [ReadinessTypeId]: { readonly _Ports: Types.Covariant<Ports> }
  readonly _tag: "Healthy" | "Completed" | "Check" | "All"
  readonly check: Checks.Readiness | undefined
  readonly strategies: ReadonlyArray<Readiness<Ports>>
}
```

**Members**

- `_tag`: `Healthy` and `Completed` read the container's state; `Check` runs a devnet check; `All` waits for several.

### TempoNodeOptions

Since 0.0.1. Stability: experimental.

The options of `tempoNode`.

```ts
interface TempoNodeOptions {
  readonly image?: string | undefined
  readonly blockTime?: Duration.Input | undefined
  readonly faucet?: boolean | undefined
}
```

**Members**

- `image`: The image; the pinned Tempo release by default.
- `blockTime`: How often the node seals a block; 50 milliseconds by default.
- `faucet`: Runs the faucet (`tempo_fundAddress`) on the fee tokens; `true` by default.

## Readiness

### all

Since 0.0.1. Stability: experimental.

Ready once every strategy is.

```ts
declare function all<P extends string>(...strategies: ReadonlyArray<Readiness<P>>): Readiness<P>
```

### completed

Since 0.0.1. Stability: experimental.

Ready once the container exits with code 0, for one-shot jobs; another exit code fails.

```ts
declare const completed: Readiness
```

### healthy

Since 0.0.1. Stability: experimental.

Ready once the image's or the declaration's health check reports `healthy`; `unhealthy` fails at once.

```ts
declare const healthy: Readiness
```

### http

Since 0.0.1. Stability: experimental.

Ready once a GET of `path` (`/` by default) on a named port answers `status` (200 by default). Refused
connections count as not ready yet: some runtimes forward a published port a moment after the start.

```ts
declare function http<P extends string>(
  port: P,
  options?: { readonly path?: string | undefined; readonly status?: number | undefined }
): Readiness<P>
```

### log

Since 0.0.1. Stability: experimental.

Ready once an output line matches `pattern`.

```ts
declare function log(pattern: RegExp): Readiness
```

### rpc

Since 0.0.1. Stability: experimental.

Ready once a named port answers JSON-RPC `eth_chainId` (equal to `chainId` when given) and, with `minBlock`,
`eth_blockNumber` reaches it.

```ts
declare function rpc<P extends string>(
  port: P,
  options?: { readonly chainId?: number | undefined; readonly minBlock?: bigint | undefined }
): Readiness<P>
```

## Running

### run

Since 0.0.1. Stability: experimental.

Runs a container in the current scope and waits until it is ready.

**Details**

- Pulls the image when missing, creates the container (labelled with the session), copies `files` in, starts it
  and publishes every named port on `127.0.0.1`.
- Waits for `readiness`, racing the container's exit (`ContainerFailed` with phase `exited`, its exit code and
  last output) and `startupTimeout` (`StartupTimeout` with the last output).
- Closing the scope stops the container (`SIGTERM`, then `SIGKILL` after `stopTimeout`) and removes it with its
  volumes; a teardown failure is logged, never raised.

```ts
declare function run(): <Ports extends string>(
  self: Container<Ports>
) => Effect.Effect<Handle<Ports>, DevnetError.DevnetError, Docker.Docker | Scope.Scope>
declare function run<Ports extends string>(
  self: Container<Ports>
): Effect.Effect<Handle<Ports>, DevnetError.DevnetError, Docker.Docker | Scope.Scope>
```

**Example** (A container for one test)

```ts
import { Container } from "devnet/effect"
import { Effect } from "effect"

declare const web: Container.Container<"http">

const program = Effect.scoped(Effect.gen(function*() {
  const handle = yield* Container.run(web)
  return handle.ports.http.url
}))
```

## Services

### isolatePostgres

Since 0.0.1. Stability: experimental.

An isolation participant for a running Postgres from `postgres`: register it with the devnet's isolation
registry to restore the database with the chains.

```ts
declare function isolatePostgres(
  handle: Handle<"postgres">,
  options?: { readonly database?: string | undefined; readonly chains?: ReadonlyArray<string> | undefined }
): Effect.Effect<Isolation.Participant, never, Docker.Docker>
```

### otterscan

Since 0.0.1. Stability: experimental.

Otterscan, the block explorer, pointed at a chain's JSON-RPC URL on this host (it runs in the browser, so the
host's URL is the one it needs). It serves on its `http` port.

```ts
declare function otterscan(
  options: { readonly rpcUrl: string; readonly image?: string | undefined; readonly name?: string | undefined }
): Container<"http">
```

**Example** (An explorer for a chain)

```ts
import { Container } from "devnet/effect"

declare const rpcUrl: string

const explorer = Container.otterscan({ rpcUrl })
```

### postgres

Since 0.0.1. Stability: experimental.

A Postgres server for tests: its data on tmpfs, a random password, ready once `pg_isready` passes.

**Details**

The URL is `postgres://postgres:<password>@127.0.0.1:<port>/<database>` from the handle's `postgres` port and the
declaration's `password`. In a stack enabled in a devnet (`Stack.module`), the database is isolated per test:
a snapshot copies it into a template database and a revert recreates it from there.

```ts
declare function postgres(options?: PostgresOptions): Container<"postgres"> & { readonly password: string }
```

**Example** (A database per test run)

```ts
import { Container } from "devnet/effect"

const db = Container.postgres({ database: "app" })
```
