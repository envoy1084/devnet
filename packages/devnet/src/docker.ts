/**
 * Containers, stacks and compose projects behind Promises, on the Docker Engine of this machine.
 *
 * **Example** (A database for a test file)
 *
 * ```ts
 * import { postgres, startContainer } from "devnet/docker"
 *
 * const db = postgres()
 * await using running = await startContainer(db)
 * const url = `postgres://postgres:${db.password}@127.0.0.1:${running.ports.postgres.port}/devnet`
 * ```
 *
 * @stability experimental
 * @since 0.0.1
 */
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as ManagedRuntime from "effect/ManagedRuntime"
import * as Scope from "effect/Scope"

import * as Compose from "./effect/Compose.ts"
import * as Container from "./effect/Container.ts"
import type * as DevnetError from "./effect/DevnetError.ts"
import * as Docker from "./effect/Docker.ts"
import type * as Logs from "./effect/Logs.ts"
import * as Stack from "./effect/Stack.ts"
import { iterate } from "./promise/internal/iterate.ts"
import { type FacadeState, run, settle, stop } from "./promise/internal/runtime.ts"
import type { CallOptions } from "./promise/types.ts"

/**
 * Where the Engine is, and cancelling a start.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface DockerOptions {
  /** The Engine's unix socket; discovered by default (`DOCKER_HOST`, the docker context, the usual runtimes). */
  readonly socket?: string | undefined
  /** Cancels the start only: it rejects with `signal.reason` and removes what had started. */
  readonly signal?: AbortSignal | undefined
}

/**
 * A running container. `stop()` (or leaving an `await using` block) stops and removes it.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface ContainerHandle<Ports extends string> extends AsyncDisposable {
  readonly id: string
  readonly name: string
  readonly ports: Container.Handle<Ports>["ports"]
  readonly internal: Container.Handle<Ports>["internal"]
  /** Its output, replayed then followed, until it stops. */
  readonly logs: (options?: CallOptions) => AsyncIterable<Logs.LogLine>
  /** Its exit code, once it is no longer running. */
  readonly exited: (options?: CallOptions) => Promise<number>
  readonly stop: () => Promise<void>
}

/**
 * A running stack. `stop()` (or leaving an `await using` block) stops its services in reverse order.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface StackHandle<S extends Stack.Any> extends AsyncDisposable {
  readonly network: string
  readonly services: {
    readonly [K in keyof S["services"]]: Omit<
      ContainerHandle<Stack.PortsOf<S["services"][K]>>,
      "stop" | typeof Symbol.asyncDispose
    >
  }
  /** Every service's output, merged. */
  readonly logs: (options?: CallOptions) => AsyncIterable<Logs.LogLine>
  readonly stop: () => Promise<void>
}

/**
 * A running compose project. `stop()` (or leaving an `await using` block) takes it down with its volumes.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface ComposeHandle<Ports extends string> extends AsyncDisposable {
  readonly project: string
  readonly ports: Compose.Handle<Ports>["ports"]
  readonly logs: (options?: CallOptions) => AsyncIterable<Logs.LogLine>
  readonly stop: () => Promise<void>
}

/**
 * Declares a container (`Container.make` in `devnet/effect`).
 *
 * @stability experimental
 * @category declarations
 * @since 0.0.1
 */
export const container: typeof Container.make = Container.make

/**
 * Declares a stack (`Stack.make` in `devnet/effect`).
 *
 * @stability experimental
 * @category declarations
 * @since 0.0.1
 */
export const stack: typeof Stack.make = Stack.make

/**
 * Declares a compose project (`Compose.make` in `devnet/effect`).
 *
 * @stability experimental
 * @category declarations
 * @since 0.0.1
 */
export const compose: typeof Compose.make = Compose.make

/**
 * The real Tempo node as a chain backend: `tempo({ backend: tempoNode() })`.
 *
 * @stability experimental
 * @category declarations
 * @since 0.0.1
 */
export const tempoNode: typeof Container.tempoNode = Container.tempoNode

/**
 * Arbitrum Nitro in dev mode as a chain backend: `custom({ backend: nitroDevnode() })`.
 *
 * @stability experimental
 * @category declarations
 * @since 0.0.1
 */
export const nitroDevnode: typeof Container.nitroDevnode = Container.nitroDevnode

/**
 * anvil in a container as a chain backend: `ethereum({ backend: anvil() })`.
 *
 * @stability experimental
 * @category declarations
 * @since 0.0.1
 */
export const anvil: typeof Container.anvil = Container.anvil

/**
 * A Postgres server for tests (`Container.postgres`).
 *
 * @stability experimental
 * @category declarations
 * @since 0.0.1
 */
export const postgres: typeof Container.postgres = Container.postgres

/**
 * Otterscan pointed at a chain's URL (`Container.otterscan`).
 *
 * @stability experimental
 * @category declarations
 * @since 0.0.1
 */
export const otterscan: typeof Container.otterscan = Container.otterscan

const platform = (options: DockerOptions | undefined) =>
  Layer.provideMerge(Docker.layer({ socket: options?.socket }), NodeServices.layer)

type Services = Layer.Success<ReturnType<typeof platform>>

// Starts something scoped on a runtime of its own; a failure or an abort rejects and leaves nothing running.
const start = async <A>(
  name: string,
  method: string,
  effect: Effect.Effect<A, DevnetError.DevnetError, Services | Scope.Scope>,
  options: DockerOptions | undefined
): Promise<{ readonly state: FacadeState; readonly value: A }> => {
  const signal = options?.signal
  if (signal?.aborted === true) throw signal.reason
  const runtime = ManagedRuntime.make(platform(options))
  const scope = await runtime.runPromise(Scope.make())
  const started = await runtime.runPromiseExit(Scope.provide(scope)(effect), { signal })
  if (Exit.isFailure(started)) {
    await runtime.runPromise(Scope.close(scope, Exit.void)).catch(() => undefined)
    await runtime.dispose()
    // A failed exit always throws.
    return settle(started as Exit.Exit<never, unknown>, { id: name, method, signal, stopped: false })
  }
  const state: FacadeState = {
    id: name,
    runtime: runtime as unknown as FacadeState["runtime"],
    closed: Deferred.makeUnsafe<void>(),
    scope,
    transports: [],
    stopping: new AbortController(),
    onStopped: [],
    phase: "running",
    stopPromise: undefined
  }
  return { state, value: started.value }
}

const containerMembers = <Ports extends string>(state: FacadeState, handle: Container.Handle<Ports>) => ({
  id: handle.id,
  name: handle.name,
  ports: handle.ports,
  internal: handle.internal,
  logs: (call?: CallOptions) => iterate(state, handle.logs.lines, call),
  exited: (call?: CallOptions) => run(state, "exited", handle.exited, call)
})

/**
 * Runs a container and resolves once it is ready (`Container.run` in `devnet/effect`).
 *
 * @stability experimental
 * @category running
 * @since 0.0.1
 */
export const startContainer = async <Ports extends string>(
  self: Container.Container<Ports>,
  options?: DockerOptions
): Promise<ContainerHandle<Ports>> => {
  const { state, value } = await start(self.name, "startContainer", Container.run(self), options)
  return { ...containerMembers(state, value), stop: () => stop(state), [Symbol.asyncDispose]: () => stop(state) }
}

/**
 * Runs a stack and resolves once every service is ready (`Stack.run` in `devnet/effect`).
 *
 * @stability experimental
 * @category running
 * @since 0.0.1
 */
export const startStack = async <S extends Stack.Any>(self: S, options?: DockerOptions): Promise<StackHandle<S>> => {
  const { state, value } = await start(self.identifier, "startStack", Stack.run(self), options)
  const services = Object.fromEntries(
    Object.entries(value.services as Record<string, Container.Handle<string>>).map((
      [name, service]
    ) => [name, containerMembers(state, service)])
  )
  return {
    network: value.network,
    services: services as StackHandle<S>["services"],
    logs: (call) => iterate(state, value.logs, call),
    stop: () => stop(state),
    [Symbol.asyncDispose]: () => stop(state)
  }
}

/**
 * Starts a compose project and resolves once its services are up (`Compose.run` in `devnet/effect`).
 *
 * @stability experimental
 * @category running
 * @since 0.0.1
 */
export const startCompose = async <Id extends string, Ports extends string>(
  self: Compose.Compose<Id, Ports>,
  options?: DockerOptions
): Promise<ComposeHandle<Ports>> => {
  const { state, value } = await start(self.identifier, "startCompose", Compose.run(self), options)
  return {
    project: value.project,
    ports: value.ports,
    logs: (call) => iterate(state, value.logs.lines, call),
    stop: () => stop(state),
    [Symbol.asyncDispose]: () => stop(state)
  }
}

const once = async <A>(
  method: string,
  effect: Effect.Effect<A, DevnetError.DevnetError, Docker.Docker>,
  options: DockerOptions | undefined
): Promise<A> => {
  const { state, value } = await start("docker", method, effect, options)
  await stop(state)
  return value
}

/**
 * Removes Docker resources earlier devnet runs left behind (`Docker.sweep` in `devnet/effect`).
 *
 * @stability experimental
 * @category cleanup
 * @since 0.0.1
 */
export const sweep = (options?: DockerOptions & Docker.SweepOptions): Promise<Docker.SweepReport> =>
  once("sweep", Docker.sweep(options), options)

/**
 * The Engine devnet talks to: its socket, version and runtime.
 *
 * @stability experimental
 * @category utilities
 * @since 0.0.1
 */
export const dockerInfo = (options?: DockerOptions): Promise<Docker.Info & { readonly socket: string }> =>
  once("dockerInfo", Docker.Docker.use((docker) => Effect.succeed({ ...docker.info, socket: docker.socket })), options)
