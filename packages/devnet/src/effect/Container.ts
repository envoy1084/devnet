/**
 * Containers as data, run in a scope.
 *
 * A `Container` declares an image, its named ports and how to tell it is ready. `run` pulls the image, starts the
 * container with every port published on `127.0.0.1`, streams its output into `Logs`, and waits until it is ready
 * while racing its exit and a startup timeout. Closing the scope stops and removes it, with its volumes.
 *
 * Chains and sidecars run in containers through `layerBackend` and `layerSidecar`, which route the specs that ask
 * for a container and leave the rest to the process backend.
 *
 * @stability experimental
 * @since 0.0.1
 */
import * as Deferred from "effect/Deferred"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import { dual } from "effect/Function"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import type * as HttpClient from "effect/http/HttpClient"
import * as Layer from "effect/Layer"
import type * as Path from "effect/Path"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type * as Redacted from "effect/Redacted"
import * as Schedule from "effect/Schedule"
import type * as Scope from "effect/Scope"
import type * as Types from "effect/Types"

import * as Backend from "./Backend.ts"
import * as DevnetError from "./DevnetError.ts"
import * as Docker from "./Docker.ts"
import { makeBackend, makeSidecar } from "./internal/docker/containerBackend.ts"
import { engines, nitroArgs, tempoNodeArgs } from "./internal/docker/engines.ts"
import * as Images from "./internal/docker/images.ts"
import { lastOutput, launch } from "./internal/docker/launch.ts"
import * as Logs from "./Logs.ts"
import type * as Ports from "./Ports.ts"
import * as Checks from "./Readiness.ts"
import * as Sidecar from "./Sidecar.ts"

const TypeId = "~devnet/effect/Container"
const ReadinessTypeId = "~devnet/effect/Container/Readiness"

/**
 * A container's own health check, as the Engine runs it.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Healthcheck {
  /** Such as `["CMD", "pg_isready"]` or `["CMD-SHELL", "wget -q -O- localhost"]`. */
  readonly test: ReadonlyArray<string>
  readonly interval?: Duration.Input | undefined
  readonly timeout?: Duration.Input | undefined
  readonly retries?: number | undefined
  readonly startPeriod?: Duration.Input | undefined
}

/**
 * When a started container counts as ready; the port names it reads are checked against the container's.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Readiness<out Ports extends string = never> extends Pipeable.Pipeable {
  readonly [ReadinessTypeId]: { readonly _Ports: Types.Covariant<Ports> }
  /** `Healthy` and `Completed` read the container's state; `Check` runs a devnet check; `All` waits for several. */
  readonly _tag: "Healthy" | "Completed" | "Check" | "All"
  readonly check: Checks.Readiness | undefined
  readonly strategies: ReadonlyArray<Readiness<Ports>>
}

/**
 * What `make` takes.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Options<Ports extends string> {
  /** The log source, the label and, inside a stack, the network alias. */
  readonly name: string
  /** `name:tag@sha256:…`; pinning by digest is recommended. */
  readonly image: string
  readonly command?: ReadonlyArray<string> | undefined
  readonly entrypoint?: ReadonlyArray<string> | undefined
  readonly env?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
  /** Port name → container tcp port; each is published on a free port of `127.0.0.1`. */
  readonly ports?: Readonly<Record<Ports, number>> | undefined
  /** `healthy` with a `healthcheck`, else ready once started. */
  readonly readiness?: Readiness<NoInfer<Ports>> | undefined
  readonly healthcheck?: Healthcheck | undefined
  readonly tmpfs?: Readonly<Record<string, string>> | undefined
  /** Container path → an anonymous volume, or a named one; both are removed with the container. */
  readonly volumes?: Readonly<Record<string, "anonymous" | "named">> | undefined
  /** Container path → contents, copied in before the container starts. */
  readonly files?: Readonly<Record<string, string | Uint8Array>> | undefined
  /** Maps `host.docker.internal` to the host; `true` by default. */
  readonly hostAccess?: boolean | undefined
  readonly user?: string | undefined
  /** When to pull: `"missing"` by default. */
  readonly pull?: "missing" | "always" | "never" | undefined
  readonly auth?: Docker.RegistryAuth | undefined
  /** How long a stop waits between `SIGTERM` and `SIGKILL`; 5 seconds by default. */
  readonly stopTimeout?: Duration.Input | undefined
  /** How long readiness may take; 60 seconds by default. */
  readonly startupTimeout?: Duration.Input | undefined
  readonly platform?: string | undefined
}

/**
 * A container declaration: data, started by `run`.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Container<Ports extends string = string> extends Pipeable.Pipeable, Omit<Options<Ports>, "ports"> {
  readonly [TypeId]: typeof TypeId
  readonly ports: Readonly<Record<Ports, number>>
}

/**
 * A running container, valid until the scope that ran it closes.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Handle<Ports extends string> {
  readonly id: string
  readonly name: string
  /** Each named port as published on the host. */
  readonly ports: Readonly<
    Record<Ports, { readonly host: "127.0.0.1"; readonly port: number; readonly url: string }>
  >
  /** Each named port as other containers of its network reach it: `http://<name>:<port>`. */
  readonly internal: Readonly<Record<Ports, string>>
  /** Its output, kept after it stops. */
  readonly logs: Logs.Logs
  /** Its exit code once it is no longer running. */
  readonly exited: Effect.Effect<number, DevnetError.DevnetError>
}

/**
 * Checks whether a value is a `Container`.
 *
 * @stability experimental
 * @category guards
 * @since 0.0.1
 */
export const isContainer = (u: unknown): u is Container => Predicate.hasProperty(u, TypeId)

const Proto = { ...Pipeable.Prototype, [TypeId]: TypeId }

/**
 * Declares a container. Nothing runs until `run`.
 *
 * **Example** (A static web server)
 *
 * ```ts
 * import { Container } from "devnet/effect"
 *
 * const web = Container.make({
 *   name: "web",
 *   image: "busybox:1.37.0",
 *   command: ["httpd", "-f", "-p", "8080"],
 *   ports: { http: 8080 },
 *   readiness: Container.http("http", { status: 404 })
 * })
 * ```
 *
 * @stability experimental
 * @category constructors
 * @since 0.0.1
 */
export const make = <const Ports extends string = never>(options: Options<Ports>): Container<Ports> =>
  Object.assign(Object.create(Proto), { ...options, ports: options.ports ?? {} })

const ReadinessProto = { ...Pipeable.Prototype, [ReadinessTypeId]: { _Ports: (_: never) => _ } }

const strategy = <Ports extends string>(
  _tag: Readiness["_tag"],
  check: Checks.Readiness | undefined,
  strategies: ReadonlyArray<Readiness<Ports>> = []
): Readiness<Ports> => Object.assign(Object.create(ReadinessProto), { _tag, check, strategies })

/**
 * Ready once the image's or the declaration's health check reports `healthy`; `unhealthy` fails at once.
 *
 * @stability experimental
 * @category readiness
 * @since 0.0.1
 */
export const healthy: Readiness = strategy("Healthy", undefined)

/**
 * Ready once the container exits with code 0, for one-shot jobs; another exit code fails.
 *
 * @stability experimental
 * @category readiness
 * @since 0.0.1
 */
export const completed: Readiness = strategy("Completed", undefined)

/**
 * Ready once a GET of `path` (`/` by default) on a named port answers `status` (200 by default). Refused
 * connections count as not ready yet: some runtimes forward a published port a moment after the start.
 *
 * @stability experimental
 * @category readiness
 * @since 0.0.1
 */
export const http = <P extends string>(
  port: P,
  options?: { readonly path?: string | undefined; readonly status?: number | undefined }
): Readiness<P> =>
  strategy("Check", Checks.http({ endpoint: port, path: options?.path ?? "/", status: options?.status }))

/**
 * Ready once a named port answers JSON-RPC `eth_chainId` (equal to `chainId` when given) and, with `minBlock`,
 * `eth_blockNumber` reaches it.
 *
 * @stability experimental
 * @category readiness
 * @since 0.0.1
 */
export const rpc = <P extends string>(
  port: P,
  options?: { readonly chainId?: number | undefined; readonly minBlock?: bigint | undefined }
): Readiness<P> => {
  const chainId = Checks.rpc({
    endpoint: port,
    expect: (result) => options?.chainId === undefined || result === `0x${options.chainId.toString(16)}`
  })
  const minBlock = options?.minBlock
  if (minBlock === undefined) return strategy("Check", chainId)
  const block = Checks.rpc({
    endpoint: port,
    method: "eth_blockNumber",
    expect: (result) => typeof result === "string" && BigInt(result) >= minBlock
  })
  return strategy("Check", Checks.all(chainId, block))
}

/**
 * Ready once an output line matches `pattern`.
 *
 * @stability experimental
 * @category readiness
 * @since 0.0.1
 */
export const log = (pattern: RegExp): Readiness => strategy("Check", Checks.logLine(pattern))

/**
 * Ready once every strategy is.
 *
 * @stability experimental
 * @category readiness
 * @since 0.0.1
 */
export const all = <P extends string>(...strategies: ReadonlyArray<Readiness<P>>): Readiness<P> =>
  strategy("All", undefined, strategies)

const nanos = (input: Duration.Input | undefined) =>
  input === undefined ? undefined : Duration.toMillis(Duration.fromInputUnsafe(input)) * 1_000_000

const containerFailure = (
  self: Container,
  fields: Omit<ConstructorParameters<typeof DevnetError.ContainerFailed>[0], "image">
) =>
  new DevnetError.DevnetError({
    module: "Container",
    method: "run",
    reason: new DevnetError.ContainerFailed({ ...fields, image: self.image })
  })

const completes = (self: Readiness<string>): boolean =>
  self._tag === "Completed" || (self._tag === "All" && self.strategies.some(completes))

const compile = (
  self: Readiness<string>,
  context: {
    readonly container: Container
    readonly docker: Docker.Docker["Service"]
    readonly id: string
    readonly exit: Deferred.Deferred<number, DevnetError.DevnetError>
  }
): Checks.Readiness => {
  switch (self._tag) {
    case "Check":
      return self.check!
    case "All": {
      const [first, ...rest] = self.strategies.map((inner) => compile(inner, context))
      return first === undefined ? Checks.custom("started", () => Effect.void) : Checks.all(first, ...rest)
    }
    case "Completed":
      return Checks.custom(
        "completed",
        () =>
          Effect.flatMap(Deferred.await(context.exit), (exitCode) =>
            exitCode === 0 ? Effect.void : Effect.flatMap(
              lastOutput(context.docker, context.id),
              (logs) =>
                Effect.fail(
                  containerFailure(context.container, { phase: "exited", container: context.id, exitCode, logs })
                )
            ))
      )
    case "Healthy":
      return Checks.custom("healthy", () =>
        context.docker.inspectContainer(context.id).pipe(
          Effect.map((inspected) => inspected.State.Health?.Status ?? "none"),
          Effect.repeat({ until: (status) => status !== "starting", schedule: Schedule.spaced("100 millis") }),
          Effect.flatMap((status) =>
            status === "healthy" ?
              Effect.void :
              Effect.flatMap(lastOutput(context.docker, context.id), (logs) =>
                Effect.fail(containerFailure(context.container, {
                  phase: "unhealthy",
                  container: context.id,
                  logs,
                  detail: status === "none" ? "it has no health check" : "its health check failed"
                })))
          )
        ))
  }
}

const runImpl = Effect.fnUntraced(function*<Ports extends string>(self: Container<Ports>) {
  const docker = yield* Docker.Docker
  const portNames = Object.keys(self.ports) as Array<Ports>
  const readiness = self.readiness ?? (self.healthcheck === undefined ? all() : healthy)
  const oneShot = completes(readiness)
  const launched = yield* launch(docker, {
    ...self,
    oneShot,
    command: self.command,
    ports: Object.fromEntries(portNames.map((name) => [name, { container: self.ports[name] }])),
    healthcheck: self.healthcheck === undefined ? undefined : {
      Test: self.healthcheck.test,
      Interval: nanos(self.healthcheck.interval),
      Timeout: nanos(self.healthcheck.timeout),
      Retries: self.healthcheck.retries,
      StartPeriod: nanos(self.healthcheck.startPeriod)
    }
  })

  const logs = yield* Logs.make({ source: self.name })
  yield* Effect.forkScoped(
    Docker.intoLogs(logs, docker.logs(launched.id, { follow: true })).pipe(
      Effect.catchCause((cause) => Effect.logWarning(`devnet: reading the output of ${self.name} failed`, cause))
    )
  )
  const exit = yield* Deferred.make<number, DevnetError.DevnetError>()
  // Detached, not scoped: the wait ends when teardown stops the container, after the scope interrupted its fibers.
  yield* Effect.forkDetach(
    Effect.flatMap(Effect.exit(docker.waitContainer(launched.id)), (done) => Deferred.done(exit, done))
  )

  const urls = Object.fromEntries(portNames.map((name) => [name, `http://127.0.0.1:${launched.ports[name]}`]))
  const target: Checks.Target = {
    process: self.name,
    chain: undefined,
    logs,
    endpoint: (name) =>
      urls[name] === undefined
        ? Effect.fail(containerFailure(self, {
          phase: "readiness",
          container: launched.id,
          logs: [],
          detail: `the readiness check reads port "${name}", which the container does not declare`
        }))
        : Effect.succeed(urls[name]),
    // A one-shot job is expected to exit: its own check reads the exit code.
    exited: oneShot ? Effect.never : Effect.map(
      Effect.orElseSucceed(Deferred.await(exit), () => -1),
      (exitCode) => ({ pid: undefined, exitCode, signal: undefined })
    )
  }
  yield* Checks.run(compile(readiness, { container: self, docker, id: launched.id, exit }), target, {
    timeout: self.startupTimeout ?? "60 seconds"
  }).pipe(
    Effect.provide(FetchHttpClient.layer),
    Effect.catchReason(
      "DevnetError",
      "ProcessCrashed",
      (reason) =>
        Effect.flatMap(lastOutput(docker, launched.id), (logs) =>
          Effect.fail(containerFailure(self, {
            phase: "exited",
            container: launched.id,
            exitCode: reason.exitCode,
            logs
          })))
    )
  )

  return {
    id: launched.id,
    name: self.name,
    ports: Object.fromEntries(portNames.map((name) => [name, {
      host: "127.0.0.1",
      port: launched.ports[name]!,
      url: urls[name]!
    }])),
    internal: Object.fromEntries(portNames.map((name) => [name, `http://${self.name}:${self.ports[name]}`])),
    logs,
    exited: Deferred.await(exit)
  } as Handle<Ports>
})

/**
 * Runs a container in the current scope and waits until it is ready.
 *
 * **Details**
 *
 * - Pulls the image when missing, creates the container (labelled with the session), copies `files` in, starts it
 *   and publishes every named port on `127.0.0.1`.
 * - Waits for `readiness`, racing the container's exit (`ContainerFailed` with phase `exited`, its exit code and
 *   last output) and `startupTimeout` (`StartupTimeout` with the last output).
 * - Closing the scope stops the container (`SIGTERM`, then `SIGKILL` after `stopTimeout`) and removes it with its
 *   volumes; a teardown failure is logged, never raised.
 *
 * **Example** (A container for one test)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Container } from "devnet/effect"
 *
 * declare const web: Container.Container<"http">
 *
 * const program = Effect.scoped(Effect.gen(function*() {
 *   const handle = yield* Container.run(web)
 *   return handle.ports.http.url
 * }))
 * ```
 *
 * @stability experimental
 * @category running
 * @since 0.0.1
 */
export const run: {
  (): <Ports extends string>(
    self: Container<Ports>
  ) => Effect.Effect<Handle<Ports>, DevnetError.DevnetError, Docker.Docker | Scope.Scope>
  <Ports extends string>(
    self: Container<Ports>
  ): Effect.Effect<Handle<Ports>, DevnetError.DevnetError, Docker.Docker | Scope.Scope>
} = dual((args) => isContainer(args[0]), runImpl)

/**
 * Runs a chain's anvil in a container (Foundry's image, pinned) instead of a local process.
 *
 * **Details**
 *
 * The chain's instance directory is mounted at the same path, so state files and the accounts file are shared
 * with devnet. devnet still probes the local anvil binary for the flags it supports.
 *
 * **Example** (An ethereum chain in a container)
 *
 * ```ts
 * import { Chain, Container } from "devnet/effect"
 *
 * const l1 = Chain.ethereum({ backend: Container.anvil() })
 * ```
 *
 * @stability experimental
 * @category backends
 * @since 0.0.1
 */
export const anvil = (options?: { readonly image?: string | undefined }): Backend.Ref => ({
  _tag: "BackendRef",
  kind: "container",
  engine: "anvil",
  image: options?.image ?? Images.foundry
})

/**
 * The options of `tempoNode`.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface TempoNodeOptions {
  /** The image; the pinned Tempo release by default. */
  readonly image?: string | undefined
  /** How often the node seals a block; 50 milliseconds by default. */
  readonly blockTime?: Duration.Input | undefined
  /** Runs the faucet (`tempo_fundAddress`) on the fee tokens; `true` by default. */
  readonly faucet?: boolean | undefined
}

/**
 * Runs a Tempo chain on the real Tempo node in a container, for checks against the node itself rather than
 * anvil's emulation.
 *
 * **Details**
 *
 * The node runs chain id 1337 at hardfork T15 in dev mode, with anvil's first ten accounts funded and a faucet on
 * the fee tokens, so `fundFeeToken` works through `tempo_fundAddress`.
 *
 * **Gotchas**
 *
 * The node stamps blocks with its own clock and has no anvil cheats or snapshots: `setBalance`, `snapshot`,
 * `devnet.clock` and the like fail with `Unsupported`. A devnet that uses it isolates tests per file.
 *
 * **Example** (The real Tempo node)
 *
 * ```ts
 * import { Chain, Container } from "devnet/effect"
 *
 * const tempo = Chain.tempo({ backend: Container.tempoNode() })
 * ```
 *
 * @stability experimental
 * @category backends
 * @since 0.0.1
 */
export const tempoNode = (options?: TempoNodeOptions): Backend.Ref => ({
  _tag: "BackendRef",
  kind: "container",
  engine: "tempo-node",
  image: options?.image ?? Images.tempoNode,
  chainId: engines["tempo-node"].chainId,
  args: tempoNodeArgs({ blockTime: options?.blockTime ?? "50 millis", faucet: options?.faucet ?? true })
})

/**
 * The options of `nitroDevnode`.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface NitroDevnodeOptions {
  /** The image; the pinned Nitro release by default. */
  readonly image?: string | undefined
  /**
   * Prepares the chain as `nitro-devnode` does: the dev key becomes a chain owner, the L1 price is 0 and the CREATE2
   * factory is deployed. `true` by default.
   */
  readonly chainOwner?: boolean | undefined
}

/**
 * Runs an Arbitrum chain on Nitro in dev mode in a container (chain id 412346), as `nitro-devnode` does.
 *
 * **Details**
 *
 * The chain's one account is Nitro's published dev key, funded at genesis. There is no L1.
 *
 * **Gotchas**
 *
 * Nitro has no anvil cheats or snapshots: `setBalance`, `snapshot` and the like fail with `Unsupported`.
 *
 * **Example** (An Arbitrum dev chain)
 *
 * ```ts
 * import { Chain, Container } from "devnet/effect"
 *
 * const arbitrum = Chain.custom({ backend: Container.nitroDevnode() })
 * ```
 *
 * @stability experimental
 * @category backends
 * @since 0.0.1
 */
export const nitroDevnode = (options?: NitroDevnodeOptions): Backend.Ref => ({
  _tag: "BackendRef",
  kind: "container",
  engine: "nitro",
  image: options?.image ?? Images.nitroNode,
  chainId: engines.nitro.chainId,
  args: nitroArgs,
  init: options?.chainOwner ?? true
})

/**
 * The pinned Rundler image, for running the Rundler bundler in a container.
 *
 * @stability experimental
 * @category constants
 * @since 0.0.1
 */
export const rundlerImage: string = Images.rundler

/**
 * A `Backend` that starts the chains whose declaration asks for a container (`Container.anvil()`,
 * `tempoNode()`, `nitroDevnode()`) in Docker, and hands every other chain to the backend it is built on.
 *
 * **Example** (Containers on top of local processes)
 *
 * ```ts
 * import { Layer } from "effect"
 * import { Backend, Container } from "devnet/effect"
 *
 * const backends = Container.layerBackend.pipe(Layer.provide(Backend.layerProcess))
 * ```
 *
 * @stability experimental
 * @category layers
 * @since 0.0.1
 */
export const layerBackend: Layer.Layer<
  Backend.Backend,
  never,
  Backend.Backend | Docker.Docker | HttpClient.HttpClient | Ports.Ports | FileSystem.FileSystem | Path.Path
> = Layer.effect(Backend.Backend, makeBackend)

/**
 * A `Sidecar` service that runs sidecars with an `image` (or those `select` picks) as containers, and every other
 * one on the service it is built on.
 *
 * **Details**
 *
 * A container sidecar declares its ports as container port numbers; `command.args` receives them, and `endpoints`
 * receives the ports published on `127.0.0.1`. A string `command.binary` becomes the entrypoint; a resolved binary
 * keeps the image's own.
 *
 * @stability experimental
 * @category layers
 * @since 0.0.1
 */
export const layerSidecar = (options?: {
  readonly select?: ((spec: Sidecar.Spec) => boolean) | undefined
}): Layer.Layer<Sidecar.Sidecar, never, Sidecar.Sidecar | Docker.Docker | HttpClient.HttpClient> =>
  Layer.effect(Sidecar.Sidecar, makeSidecar(options?.select ?? ((spec) => spec.image !== undefined)))
