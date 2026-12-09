/**
 * The Docker Engine, reached over its unix socket with no dependency beyond `effect` and the HTTP client of
 * `@effect/platform-node`: socket discovery, API version negotiation, and the Engine endpoints devnet's containers,
 * stacks and compose projects use.
 *
 * Nothing loads or touches a socket unless a declaration asks for a container: a devnet without one never builds
 * this layer.
 *
 * @stability experimental
 * @since 0.0.1
 */
import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Layer from "effect/Layer"
import type * as Path from "effect/Path"
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import type * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as Os from "node:os"

import * as DevnetError from "./DevnetError.ts"
import { makeEndpoints } from "./internal/docker/client.ts"
import { lines } from "./internal/docker/demux.ts"
import { makeEngine } from "./internal/docker/engine.ts"
import * as Images from "./internal/docker/images.ts"
import { labelsFor } from "./internal/docker/labels.ts"
import { inSubnet, relay } from "./internal/docker/relay.ts"
import { candidates, contextHost, runtimeOf } from "./internal/docker/socket.ts"
import { sweep as sweepStale } from "./internal/docker/sweep.ts"
import { negotiate } from "./internal/docker/version.ts"
import * as Session from "./internal/session.ts"
import * as Logs from "./Logs.ts"

/**
 * What the Engine says about itself, and which runtime serves it.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Info {
  readonly serverVersion: string
  /** The newest API version the server speaks. */
  readonly serverApiVersion: string
  readonly os: string
  readonly arch: string
  readonly runtime: "docker-desktop" | "orbstack" | "colima" | "podman" | "rancher" | "engine" | "unknown"
}

/**
 * How devnet finds and talks to the Engine.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Options {
  /** A socket path or `unix://` URL; `"auto"` (the default) searches. */
  readonly socket?: "auto" | string | undefined
  /** Pins the API version, skipping negotiation (`DOCKER_API_VERSION` pins too). */
  readonly apiVersion?: string | undefined
  /** Sweeps stale sessions when the layer is built (`"on-start"`, the default) or not (`"never"`). */
  readonly sweep?: "on-start" | "never" | undefined
  /** How long, in seconds, devnet's resources may outlive an owner the sweep cannot check (86,400 by default). */
  readonly ttlSeconds?: number | undefined
}

/**
 * What to sweep: by default every stale session (owner gone, or past its time to live).
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface SweepOptions {
  /** Counts any session created longer ago than this, in milliseconds, as stale, whatever its time to live. */
  readonly olderThanMs?: number | undefined
  /** Lists what would go, removes nothing. */
  readonly dryRun?: boolean | undefined
  /** Sweeps this one session (unless it is the current one). */
  readonly session?: string | undefined
}

/**
 * What a sweep removed, by kind, and what it could not.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface SweepReport {
  readonly sessions: ReadonlyArray<string>
  readonly containers: ReadonlyArray<string>
  readonly networks: ReadonlyArray<string>
  readonly volumes: ReadonlyArray<string>
  readonly composeProjects: ReadonlyArray<string>
  readonly failures: ReadonlyArray<{ readonly resource: string; readonly detail: string }>
}

/**
 * Labels on a container, network or volume.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export type Labels = Readonly<Record<string, string>>

/**
 * Resources to list: a label with a value, or a label set to anything (`true`).
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export type LabelFilter = Readonly<Record<string, string | true>>

/**
 * Registry credentials: a username and password, or an identity token. Secrets stay redacted.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export type RegistryAuth =
  | { readonly username: string; readonly password: Redacted.Redacted<string>; readonly serveraddress: string }
  | { readonly identitytoken: Redacted.Redacted<string> }

/**
 * How to get an image: pull it when missing (the default), always, or never; credentials default to the docker
 * config's (`auths`, credential helpers).
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface PullOptions {
  readonly policy?: "missing" | "always" | "never" | undefined
  readonly auth?: RegistryAuth | undefined
  readonly platform?: string | undefined
}

/**
 * The body of `POST /containers/create`: the fields devnet sends, in the Engine's own shape.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface CreateContainer {
  readonly Image: string
  readonly Cmd?: ReadonlyArray<string> | undefined
  readonly Entrypoint?: ReadonlyArray<string> | undefined
  readonly Env?: ReadonlyArray<string> | undefined
  readonly User?: string | undefined
  readonly WorkingDir?: string | undefined
  readonly Labels?: Labels | undefined
  readonly Tty?: boolean | undefined
  readonly ExposedPorts?: Readonly<Record<string, object>> | undefined
  /** Durations in nanoseconds. */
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

/**
 * What `GET /containers/{id}/json` answers, as far as devnet reads it.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface ContainerInspect {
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

/**
 * A container in a list.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface ContainerSummary {
  readonly Id: string
  readonly Names: ReadonlyArray<string>
  readonly Image: string
  readonly State: string
  readonly Labels: Labels
}

/**
 * A network in a list.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface NetworkSummary {
  readonly Id: string
  readonly Name: string
  readonly Labels: Labels
}

/**
 * What `GET /networks/{id}` answers, as far as devnet reads it.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface NetworkInspect extends NetworkSummary {
  readonly IPAM?:
    | { readonly Config?: ReadonlyArray<{ readonly Gateway?: string; readonly Subnet?: string }> | null }
    | undefined
}

/**
 * A volume in a list.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface VolumeSummary {
  readonly Name: string
  readonly Labels: Labels | null
}

/**
 * The Docker Engine devnet talks to, and the endpoints it uses. Every failure is a `DevnetError` with a
 * `ContainerFailed` reason naming the phase and the Engine's message.
 *
 * @stability experimental
 * @category services
 * @since 0.0.1
 */
export class Docker extends Context.Service<Docker, {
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

/**
 * One frame of a container's output: which stream, and its bytes.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface LogFrame {
  readonly stream: "stdout" | "stderr"
  readonly bytes: Uint8Array
}

/**
 * Appends a container's output to a devnet log buffer, line by line and stream by stream (redacted as the buffer
 * redacts).
 *
 * **Example** (A container's logs in devnet's buffer)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Docker, Logs } from "devnet/effect"
 *
 * const program = Effect.gen(function*() {
 *   const docker = yield* Docker.Docker
 *   const logs = yield* Logs.make({ source: "app" })
 *   yield* Docker.intoLogs(logs, docker.logs(containerId, { follow: true }))
 * })
 * ```
 *
 * @stability experimental
 * @category logs
 * @since 0.0.1
 */
export const intoLogs = <E, R>(
  logs: Logs.Logs,
  frames: Stream.Stream<LogFrame, E, R>
): Effect.Effect<void, E, R> =>
  lines(frames).pipe(Stream.runForEach((line) => Logs.append(logs, line.line, { stream: line.stream })))

const unavailable = (tried: ReadonlyArray<string>) =>
  new DevnetError.DevnetError({
    module: "Docker",
    method: "layer",
    reason: new DevnetError.DockerUnavailable({
      detail: "no-socket",
      tried,
      hint: "start Docker (Docker Desktop, OrbStack, Colima, Podman), or set DOCKER_HOST or the socket option"
    })
  })

interface VersionBody {
  readonly Version?: string
  readonly ApiVersion?: string
  readonly MinAPIVersion?: string
  readonly Os?: string
  readonly Arch?: string
  readonly Platform?: { readonly Name?: string }
  readonly Components?: ReadonlyArray<{ readonly Name?: string }>
}

/**
 * The Engine over an HTTP client of your choice for a socket path (Bun: `(socket) =>
 * BunHttpClient.layerOptions({ unix: socket })`).
 *
 * **Details**
 *
 * The socket is the first that exists and answers `GET /_ping`, in this order: `socket`, `DOCKER_HOST`, the current
 * docker context, `/var/run/docker.sock`, then the sockets of Docker Desktop, OrbStack, Colima, Rancher Desktop,
 * rootless Docker and Podman. The API version is the server's, at most 1.47; a server older than 1.41 fails with
 * `DockerUnavailable`. Only unix sockets are supported.
 *
 * @stability experimental
 * @category layers
 * @since 0.0.1
 */
export const layerClient = (
  makeClient: (socket: string) => Layer.Layer<HttpClient.HttpClient>,
  options: Options = {}
): Layer.Layer<
  Docker,
  DevnetError.DevnetError,
  FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
> =>
  Layer.effect(
    Docker,
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const environment = { env: process.env, home: Os.homedir(), uid: process.getuid?.() }
      const context = yield* contextHost(environment)
      const list = yield* candidates({ option: options.socket, environment, context })
      const tried: Array<string> = []
      for (const candidate of list) {
        if (!(yield* fs.exists(candidate.path).pipe(Effect.orElseSucceed(() => false)))) {
          tried.push(`${candidate.path} (${candidate.source}: missing)`)
          continue
        }
        const client = yield* Layer.build(makeClient(candidate.path)).pipe(
          Effect.map((built) => Context.get(built, HttpClient.HttpClient))
        )
        const discovery = makeEngine(client, candidate.path, undefined)
        const operation = { method: "layer", phase: "start" } as const
        const pinged = yield* Effect.result(discovery.json(operation, HttpClientRequest.get("/_ping")))
        if (pinged._tag === "Failure") {
          tried.push(`${candidate.path} (${candidate.source}: no answer)`)
          continue
        }
        const version = (yield* discovery.json<VersionBody>(operation, HttpClientRequest.get("/version"))).body
        const negotiated = negotiate(
          { apiVersion: version.ApiVersion ?? "1.41", minApiVersion: version.MinAPIVersion },
          options.apiVersion ?? process.env["DOCKER_API_VERSION"]
        )
        if (Result.isFailure(negotiated)) {
          return yield* new DevnetError.DevnetError({
            module: "Docker",
            method: "layer",
            reason: new DevnetError.DockerUnavailable({
              detail: "api-too-old",
              socket: candidate.path,
              tried: [candidate.path],
              hint: negotiated.failure
            })
          })
        }
        const endpoints = yield* makeEndpoints(makeEngine(client, candidate.path, negotiated.success))
        const ttlSeconds = options.ttlSeconds ?? 86_400
        const service = Docker.of({
          ...endpoints,
          labels: (source, chain) => labelsFor({ source, chain, ttlSeconds }),
          socket: candidate.path,
          apiVersion: negotiated.success,
          info: {
            serverVersion: version.Version ?? "unknown",
            serverApiVersion: version.ApiVersion ?? "unknown",
            os: version.Os ?? "unknown",
            arch: version.Arch ?? "unknown",
            runtime: runtimeOf(candidate.path, {
              platform: version.Platform?.Name ?? "",
              components: (version.Components ?? []).map((component) => component.Name ?? "")
            })
          }
        })
        if (options.sweep !== "never") {
          yield* sweepStale(service).pipe(
            Effect.tap((report) =>
              report.containers.length + report.networks.length + report.volumes.length === 0
                ? Effect.void
                : Effect.logInfo("devnet: swept stale Docker resources", report)
            ),
            Effect.catchCause((cause) => Effect.logWarning("devnet: the Docker startup sweep failed", cause))
          )
        }
        return service
      }
      return yield* unavailable(tried)
    })
  )

/**
 * The Engine over Node's undici client.
 *
 * **Example** (Where is Docker?)
 *
 * ```ts
 * import { NodeServices } from "@effect/platform-node"
 * import { Effect } from "effect"
 * import { Docker } from "devnet/effect"
 *
 * const program = Effect.gen(function*() {
 *   const docker = yield* Docker.Docker
 *   console.log(docker.socket, docker.apiVersion, docker.info.runtime)
 * }).pipe(Effect.provide(Docker.layer()), Effect.provide(NodeServices.layer))
 * ```
 *
 * @stability experimental
 * @category layers
 * @since 0.0.1
 */
export const layer = (
  options?: Options
): Layer.Layer<
  Docker,
  DevnetError.DevnetError,
  FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
> => layerClient((socket) => NodeHttpClient.layerUndiciOptions({ connect: { socketPath: socket } }), options)

/**
 * Removes Docker resources earlier devnet runs left behind: those of a session whose owner process on this host is
 * gone, or that outlived their time to live. The current session's are never touched; failures are reported, not
 * raised.
 *
 * **Example** (Clearing leftovers by hand)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Docker } from "devnet/effect"
 *
 * const report = Docker.sweep({ dryRun: true }) // what would go
 * ```
 *
 * @stability experimental
 * @category cleanup
 * @since 0.0.1
 */
export const sweep = (options?: SweepOptions): Effect.Effect<SweepReport, DevnetError.DevnetError, Docker> =>
  Effect.gen(function*() {
    return yield* sweepStale(yield* Docker, options)
  })

/**
 * The address a container uses to reach a server on this host, such as a chain run by the process backend.
 *
 * **Details**
 *
 * Containers devnet starts map `host.docker.internal` to the host (`host-gateway`). On Docker Desktop, OrbStack,
 * Colima and Rancher Desktop that name reaches the host's loopback, so it is returned. On a Linux engine it reaches
 * the bridge gateway instead, and a server bound only to `127.0.0.1` is unreachable: the gateway address is
 * returned, and the server must also listen on it (for anvil, `server: { host: ["127.0.0.1", address] }`).
 *
 * @stability experimental
 * @category host access
 * @since 0.0.1
 */
export const hostAddress: Effect.Effect<string, DevnetError.DevnetError, Docker> = Effect.gen(function*() {
  const docker = yield* Docker
  if (docker.info.runtime !== "engine" && docker.info.runtime !== "unknown") return "host.docker.internal"
  const bridge = yield* docker.inspectNetwork("bridge")
  return bridge.IPAM?.Config?.find((config) => config.Gateway !== undefined)?.Gateway ?? "host.docker.internal"
})

/**
 * A URL of a server on this host (such as a chain's `rpcUrl` on `127.0.0.1`) as containers reach it, valid until the
 * scope closes.
 *
 * **Details**
 *
 * On Docker Desktop, OrbStack, Colima and Rancher Desktop the host becomes `host.docker.internal`. On a Linux
 * engine, where that name reaches the bridge gateway and a loopback server is not listening, devnet relays a free
 * port of the gateway address to the server's port for as long as the scope lives, for containers on the bridge network
 * or on a network this devnet created only.
 *
 * **Example** (A container calling a chain on the host)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Docker } from "devnet/effect"
 *
 * declare const rpcUrl: string
 *
 * const program = Effect.scoped(Effect.gen(function*() {
 *   const url = yield* Docker.fromContainers(rpcUrl) // "http://host.docker.internal:8545" on Docker Desktop
 * }))
 * ```
 *
 * @stability experimental
 * @category host access
 * @since 0.0.1
 */
export const fromContainers = (url: string): Effect.Effect<string, DevnetError.DevnetError, Docker | Scope.Scope> =>
  Effect.gen(function*() {
    const original = new URL(url)
    const address = yield* hostAddress
    const port = Number(original.port || (original.protocol === "https:" ? 443 : 80))
    if (address === "host.docker.internal") return url.replace(original.host, `${address}:${port}`)
    // Containers of this host reach the relay from the bridge or from networks this run created; others are refused.
    const docker = yield* Docker
    const subnets = Effect.gen(function*() {
      const own = yield* docker.listNetworks({ "devnet.session": Session.session().id })
      const networks = yield* Effect.forEach(
        ["bridge", ...own.map((network) => network.Id)],
        (id) => Effect.orElseSucceed(docker.inspectNetwork(id), () => undefined)
      )
      return networks.flatMap((network) => network?.IPAM?.Config?.flatMap((config) => config.Subnet ?? []) ?? [])
    })
    let known: ReadonlyArray<string> = yield* Effect.orElseSucceed(subnets, () => [])
    const allow = async (remote: string) => {
      if (known.some((subnet) => inSubnet(remote, subnet))) return true
      known = await Effect.runPromise(Effect.orElseSucceed(subnets, () => known))
      return known.some((subnet) => inSubnet(remote, subnet))
    }
    const reached = yield* relay(address, port, allow)
    return url.replace(original.host, `${address}:${reached}`)
  })

/**
 * Every image devnet runs (anvil's Foundry image, the Tempo node, Nitro, Rundler, Postgres, Otterscan), pinned by
 * tag and digest: pull them ahead of a CI run so tests never wait on a registry.
 *
 * **Example** (Pre-pulling in CI)
 *
 * ```ts
 * import { Docker } from "devnet/effect"
 *
 * for (const image of Docker.pinnedImages) console.log(image) // docker pull each line
 * ```
 *
 * @stability experimental
 * @category constants
 * @since 0.0.1
 */
export const pinnedImages: ReadonlyArray<string> = Images.pinned
