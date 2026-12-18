# devnet/effect/Docker

The Docker Engine, reached over its unix socket with no dependency beyond `effect` and the HTTP client of
`@effect/platform-node`: socket discovery, API version negotiation, and the Engine endpoints devnet's containers,
stacks and compose projects use.

Nothing loads or touches a socket unless a declaration asks for a container: a devnet without one never builds
this layer.

```ts
import { Docker } from "devnet/effect"
```

Since 0.0.1. Stability: experimental.

[API reference](../README.md) · [Guides](../../README.md) · [Cleanup](#cleanup) · [Constants](#constants) · [Host access](#host-access) · [Layers](#layers) · [Logs](#logs) · [Models](#models) · [Services](#services)

## Cleanup

### sweep

Since 0.0.1. Stability: experimental.

Removes Docker resources earlier devnet runs left behind: those of a session whose owner process on this host is
gone, or that outlived their time to live. The current session's are never touched; failures are reported, not
raised.

```ts
declare function sweep(options?: SweepOptions): Effect.Effect<SweepReport, DevnetError.DevnetError, Docker>
```

**Example** (Clearing leftovers by hand)

```ts
import { Docker } from "devnet/effect"
import { Effect } from "effect"

const report = Docker.sweep({ dryRun: true }) // what would go
```

## Constants

### pinnedImages

Since 0.0.1. Stability: experimental.

Every image devnet runs (anvil's Foundry image, the Tempo node, Nitro, Rundler, Postgres, Otterscan), pinned by
tag and digest: pull them ahead of a CI run so tests never wait on a registry.

```ts
declare const pinnedImages: ReadonlyArray<string>
```

**Example** (Pre-pulling in CI)

```ts
import { Docker } from "devnet/effect"

for (const image of Docker.pinnedImages) console.log(image) // docker pull each line
```

## Host access

### fromContainers

Since 0.0.1. Stability: experimental.

A URL of a server on this host (such as a chain's `rpcUrl` on `127.0.0.1`) as containers reach it, valid until the
scope closes.

**Details**

On Docker Desktop, OrbStack, Colima and Rancher Desktop the host becomes `host.docker.internal`. On a Linux
engine, where that name reaches the bridge gateway and a loopback server is not listening, devnet relays a free
port of the gateway address to the server's port for as long as the scope lives, for containers on the bridge network
or on a network this devnet created only.

```ts
declare function fromContainers(url: string): Effect.Effect<string, DevnetError.DevnetError, Docker | Scope.Scope>
```

**Example** (A container calling a chain on the host)

```ts
import { Docker } from "devnet/effect"
import { Effect } from "effect"

declare const rpcUrl: string

const program = Effect.scoped(Effect.gen(function*() {
  const url = yield* Docker.fromContainers(rpcUrl) // "http://host.docker.internal:8545" on Docker Desktop
}))
```

### hostAddress

Since 0.0.1. Stability: experimental.

The address a container uses to reach a server on this host, such as a chain run by the process backend.

**Details**

Containers devnet starts map `host.docker.internal` to the host (`host-gateway`). On Docker Desktop, OrbStack,
Colima and Rancher Desktop that name reaches the host's loopback, so it is returned. On a Linux engine it reaches
the bridge gateway instead, and a server bound only to `127.0.0.1` is unreachable: the gateway address is
returned, and the server must also listen on it (for anvil, `server: { host: ["127.0.0.1", address] }`).

```ts
declare const hostAddress: Effect.Effect<string, DevnetError.DevnetError, Docker>
```

## Layers

### layer

Since 0.0.1. Stability: experimental.

The Engine over Node's undici client.

```ts
declare function layer(
  options?: Options
): Layer.Layer<
  Docker,
  DevnetError.DevnetError,
  FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
>
```

**Example** (Where is Docker?)

```ts
import { NodeServices } from "@effect/platform-node"
import { Docker } from "devnet/effect"
import { Effect } from "effect"

const program = Effect.gen(function*() {
  const docker = yield* Docker.Docker
  console.log(docker.socket, docker.apiVersion, docker.info.runtime)
}).pipe(Effect.provide(Docker.layer()), Effect.provide(NodeServices.layer))
```

### layerClient

Since 0.0.1. Stability: experimental.

The Engine over an HTTP client of your choice for a socket path (Bun: `(socket) =>
BunHttpClient.layerOptions({ unix: socket })`).

**Details**

The socket is the first that exists and answers `GET /_ping`, in this order: `socket`, `DOCKER_HOST`, the current
docker context, `/var/run/docker.sock`, then the sockets of Docker Desktop, OrbStack, Colima, Rancher Desktop,
rootless Docker and Podman. The API version is the server's, at most 1.47; a server older than 1.41 fails with
`DockerUnavailable`. Only unix sockets are supported.

```ts
declare function layerClient(
  makeClient: (socket: string) => Layer.Layer<HttpClient.HttpClient>,
  options?: Options
): Layer.Layer<
  Docker,
  DevnetError.DevnetError,
  FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
>
```

## Logs

### intoLogs

Since 0.0.1. Stability: experimental.

Appends a container's output to a devnet log buffer, line by line and stream by stream (redacted as the buffer
redacts).

```ts
declare function intoLogs<E, R>(logs: Logs.Logs, frames: Stream.Stream<LogFrame, E, R>): Effect.Effect<void, E, R>
```

**Example** (A container's logs in devnet's buffer)

```ts
import { Docker, Logs } from "devnet/effect"
import { Effect } from "effect"

const program = Effect.gen(function*() {
  const docker = yield* Docker.Docker
  const logs = yield* Logs.make({ source: "app" })
  yield* Docker.intoLogs(logs, docker.logs(containerId, { follow: true }))
})
```

## Models

### ContainerInspect

Since 0.0.1. Stability: experimental.

What `GET /containers/{id}/json` answers, as far as devnet reads it.

```ts
interface ContainerInspect {
  readonly Id: string
  readonly Name: string
  readonly State: {
    readonly Status: string
    readonly Running: boolean
    readonly ExitCode: number
    readonly StartedAt: string
    readonly FinishedAt: string
    readonly Health?: { readonly Status: "starting" | "healthy" | "unhealthy" | "none" } | undefined
  }
  readonly Config: { readonly Image: string; readonly Labels?: Labels | null | undefined }
  readonly NetworkSettings: {
    readonly Ports?:
      | Readonly<Record<string, ReadonlyArray<{ readonly HostIp: string; readonly HostPort: string }> | null>>
      | null
  }
}
```

### ContainerSummary

Since 0.0.1. Stability: experimental.

A container in a list.

```ts
interface ContainerSummary {
  readonly Id: string
  readonly Names: ReadonlyArray<string>
  readonly Image: string
  readonly State: string
  readonly Labels: Labels
}
```

### CreateContainer

Since 0.0.1. Stability: experimental.

The body of `POST /containers/create`: the fields devnet sends, in the Engine's own shape.

```ts
interface CreateContainer {
  readonly Image: string
  readonly Cmd?: ReadonlyArray<string> | undefined
  readonly Entrypoint?: ReadonlyArray<string> | undefined
  readonly Env?: ReadonlyArray<string> | undefined
  readonly User?: string | undefined
  readonly WorkingDir?: string | undefined
  readonly Labels?: Labels | undefined
  readonly Tty?: boolean | undefined
  readonly ExposedPorts?: Readonly<Record<string, object>> | undefined
  readonly Healthcheck?: {
    readonly Test: ReadonlyArray<string>
    readonly Interval?: number | undefined
    readonly Timeout?: number | undefined
    readonly Retries?: number | undefined
    readonly StartPeriod?: number | undefined
  } | undefined
  readonly HostConfig?: {
    readonly PortBindings?:
      | Readonly<Record<string, ReadonlyArray<{ readonly HostIp: string; readonly HostPort: string }>>>
      | undefined
    readonly ExtraHosts?: ReadonlyArray<string> | undefined
    readonly Init?: boolean | undefined
    readonly AutoRemove?: boolean | undefined
    readonly Tmpfs?: Readonly<Record<string, string>> | undefined
    readonly Mounts?:
      | ReadonlyArray<{
        readonly Type: "volume" | "bind"
        readonly Source: string
        readonly Target: string
        readonly ReadOnly?: boolean | undefined
      }>
      | undefined
  } | undefined
  readonly NetworkingConfig?: {
    readonly EndpointsConfig: Readonly<Record<string, { readonly Aliases?: ReadonlyArray<string> | undefined }>>
  } | undefined
}
```

**Members**

- `Healthcheck`: Durations in nanoseconds.

### Info

Since 0.0.1. Stability: experimental.

What the Engine says about itself, and which runtime serves it.

```ts
interface Info {
  readonly serverVersion: string
  readonly serverApiVersion: string
  readonly os: string
  readonly arch: string
  readonly runtime: "docker-desktop" | "orbstack" | "colima" | "podman" | "rancher" | "engine" | "unknown"
}
```

**Members**

- `serverApiVersion`: The newest API version the server speaks.

### LabelFilter

Since 0.0.1. Stability: experimental.

Resources to list: a label with a value, or a label set to anything (`true`).

```ts
type LabelFilter = Readonly<Record<string, string | true>>
```

### Labels

Since 0.0.1. Stability: experimental.

Labels on a container, network or volume.

```ts
type Labels = Readonly<Record<string, string>>
```

### LogFrame

Since 0.0.1. Stability: experimental.

One frame of a container's output: which stream, and its bytes.

```ts
interface LogFrame {
  readonly stream: "stdout" | "stderr"
  readonly bytes: Uint8Array
}
```

### NetworkInspect

Since 0.0.1. Stability: experimental.

What `GET /networks/{id}` answers, as far as devnet reads it.

```ts
interface NetworkInspect extends NetworkSummary {
  readonly IPAM?:
    | { readonly Config?: ReadonlyArray<{ readonly Gateway?: string; readonly Subnet?: string }> | null }
    | undefined
}
```

### NetworkSummary

Since 0.0.1. Stability: experimental.

A network in a list.

```ts
interface NetworkSummary {
  readonly Id: string
  readonly Name: string
  readonly Labels: Labels
}
```

### Options

Since 0.0.1. Stability: experimental.

How devnet finds and talks to the Engine.

```ts
interface Options {
  readonly socket?: "auto" | string | undefined
  readonly apiVersion?: string | undefined
  readonly sweep?: "on-start" | "never" | undefined
  readonly ttlSeconds?: number | undefined
}
```

**Members**

- `socket`: A socket path or `unix://` URL; `"auto"` (the default) searches.
- `apiVersion`: Pins the API version, skipping negotiation (`DOCKER_API_VERSION` pins too).
- `sweep`: Sweeps stale sessions when the layer is built (`"on-start"`, the default) or not (`"never"`).
- `ttlSeconds`: How long, in seconds, devnet's resources may outlive an owner the sweep cannot check (86,400 by default).

### PullOptions

Since 0.0.1. Stability: experimental.

How to get an image: pull it when missing (the default), always, or never; credentials default to the docker
config's (`auths`, credential helpers).

```ts
interface PullOptions {
  readonly policy?: "missing" | "always" | "never" | undefined
  readonly auth?: RegistryAuth | undefined
  readonly platform?: string | undefined
}
```

### RegistryAuth

Since 0.0.1. Stability: experimental.

Registry credentials: a username and password, or an identity token. Secrets stay redacted.

```ts
type RegistryAuth =
  | { readonly username: string; readonly password: Redacted.Redacted<string>; readonly serveraddress: string }
  | { readonly identitytoken: Redacted.Redacted<string> }
```

### SweepOptions

Since 0.0.1. Stability: experimental.

What to sweep: by default every stale session (owner gone, or past its time to live).

```ts
interface SweepOptions {
  readonly olderThanMs?: number | undefined
  readonly dryRun?: boolean | undefined
  readonly session?: string | undefined
}
```

**Members**

- `olderThanMs`: Counts any session created longer ago than this, in milliseconds, as stale, whatever its time to live.
- `dryRun`: Lists what would go, removes nothing.
- `session`: Sweeps this one session (unless it is the current one).

### SweepReport

Since 0.0.1. Stability: experimental.

What a sweep removed, by kind, and what it could not.

```ts
interface SweepReport {
  readonly sessions: ReadonlyArray<string>
  readonly containers: ReadonlyArray<string>
  readonly networks: ReadonlyArray<string>
  readonly volumes: ReadonlyArray<string>
  readonly composeProjects: ReadonlyArray<string>
  readonly failures: ReadonlyArray<{ readonly resource: string; readonly detail: string }>
}
```

### VolumeSummary

Since 0.0.1. Stability: experimental.

A volume in a list.

```ts
interface VolumeSummary {
  readonly Name: string
  readonly Labels: Labels | null
}
```

## Services

### Docker

Since 0.0.1. Stability: experimental.

The Docker Engine devnet talks to, and the endpoints it uses. Every failure is a `DevnetError` with a
`ContainerFailed` reason naming the phase and the Engine's message.

```ts
class Docker extends Context.Service<Docker, {
  /** The socket path in use. */
  readonly socket: string
  /** The API version in use. */
  readonly apiVersion: string
  readonly info: Info
  /** The labels of a resource this session creates now, for `source` (and `chain`). */
  readonly labels: (source: string, chain?: string | undefined) => Labels
  /** Makes an image present; concurrent pulls of one image share one. */
  readonly pull: (image: string, options?: PullOptions) => Effect.Effect<void, DevnetError.DevnetError>
  /** Creates a container; its id. */
  readonly createContainer: (
    body: CreateContainer,
    options?: { readonly name?: string | undefined }
  ) => Effect.Effect<string, DevnetError.DevnetError>
  readonly startContainer: (id: string) => Effect.Effect<void, DevnetError.DevnetError>
  /** Sends SIGTERM, then SIGKILL after `timeoutSeconds` (5 by default); a stopped or gone container is fine. */
  readonly stopContainer: (
    id: string,
    options?: { readonly timeoutSeconds?: number | undefined }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  /** Waits for the condition (`not-running` by default); the exit code. */
  readonly waitContainer: (
    id: string,
    options?: { readonly condition?: "not-running" | "next-exit" | "removed" | undefined }
  ) => Effect.Effect<number, DevnetError.DevnetError>
  readonly inspectContainer: (id: string) => Effect.Effect<ContainerInspect, DevnetError.DevnetError>
  /** Removes a container, its anonymous volumes too (both by default); a gone container is fine. */
  readonly removeContainer: (
    id: string,
    options?: { readonly force?: boolean | undefined; readonly volumes?: boolean | undefined }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  /** Writes files (absolute container path → contents) into a container, created or running. */
  readonly copyFiles: (
    id: string,
    files: Readonly<Record<string, string | Uint8Array>>
  ) => Effect.Effect<void, DevnetError.DevnetError>
  /** Runs a command in a running container, without a TTY; its exit code and output lines. */
  readonly exec: (
    id: string,
    command: ReadonlyArray<string>
  ) => Effect.Effect<{ readonly exitCode: number; readonly output: ReadonlyArray<string> }, DevnetError.DevnetError>
  readonly createNetwork: (name: string, labels: Labels) => Effect.Effect<string, DevnetError.DevnetError>
  readonly inspectNetwork: (idOrName: string) => Effect.Effect<NetworkInspect, DevnetError.DevnetError>
  readonly removeNetwork: (idOrName: string) => Effect.Effect<void, DevnetError.DevnetError>
  readonly createVolume: (name: string, labels: Labels) => Effect.Effect<string, DevnetError.DevnetError>
  readonly removeVolume: (name: string) => Effect.Effect<void, DevnetError.DevnetError>
  readonly listContainers: (
    filter: LabelFilter
  ) => Effect.Effect<ReadonlyArray<ContainerSummary>, DevnetError.DevnetError>
  readonly listNetworks: (filter: LabelFilter) => Effect.Effect<ReadonlyArray<NetworkSummary>, DevnetError.DevnetError>
  readonly listVolumes: (filter: LabelFilter) => Effect.Effect<ReadonlyArray<VolumeSummary>, DevnetError.DevnetError>
  /** A container's output so far (`tail` lines, all by default), and with `follow` what comes until it stops. */
  readonly logs: (
    id: string,
    options?: { readonly follow?: boolean | undefined; readonly tail?: number | undefined }
  ) => Stream.Stream<LogFrame, DevnetError.DevnetError>
}>()("devnet/effect/Docker") {}
```
