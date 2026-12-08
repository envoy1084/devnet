/**
 * Sidecars are the helper processes a devnet runs next to its chains: bundlers such as Alto and Rundler, databases,
 * explorers.
 *
 * A sidecar declares its ports by name: `"allocate"` picks a free port before the start and passes it in the
 * arguments, `"discover"` reads the port from the process's listening line, and a number is a fixed port that must
 * be free. It shares the backend's supervision: logs, readiness raced against exit, crash reporting, pid files, and
 * the process group stopped when the scope closes. A `restartable` sidecar can be stopped and started again in
 * place.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as Inspectable from "effect/Inspectable"
import * as Layer from "effect/Layer"
import type * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Predicate from "effect/Predicate"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import type * as Redacted from "effect/Redacted"
import * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"

import type * as Backend from "./Backend.ts"
import type * as Binary from "./Binary.ts"
import * as DevnetError from "./DevnetError.ts"
import * as ProcessLaunch from "./internal/processLaunch.ts"
import * as ProcessRegistry from "./internal/processRegistry.ts"
import * as Session from "./internal/session.ts"
import { discoverListening, renderArgv, supervise } from "./internal/supervisor.ts"
import type * as Logs from "./Logs.ts"
import * as Ports from "./Ports.ts"
import type * as Readiness from "./Readiness.ts"
import * as Redaction from "./Redaction.ts"

const HandleTypeId = "~devnet/effect/Sidecar/Handle"

/**
 * How a sidecar gets one of its ports: allocated before the start, discovered from its listening line, or fixed.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type PortMode = "allocate" | "discover" | number

/**
 * How to run one sidecar.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Spec {
  readonly name: string
  readonly chain?: string | undefined
  readonly command: {
    /** A resolved binary, or a command looked up on the child's `PATH`, such as `"node"`. */
    readonly binary: Binary.Resolved | string
    /** Builds the arguments from the allocated and fixed ports, so flags such as `--port 4337` can be emitted. */
    readonly args: (ports: Readonly<Record<string, Ports.Port>>) => ReadonlyArray<string | Redacted.Redacted<string>>
    readonly env?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
    readonly cwd?: string | undefined
  }
  /** Port names and how each is obtained. At most one port can be `"discover"`. */
  readonly ports: Readonly<Record<string, PortMode>>
  /** Endpoint URLs by name, from the final ports and the host. */
  readonly endpoints: (ports: Readonly<Record<string, Ports.Port>>, host: string) => Readonly<Record<string, string>>
  /** Its endpoints are named as in `endpoints`. */
  readonly readiness: Readiness.Readiness
  readonly redaction?: Redaction.Redaction | undefined
  readonly labels?: Readonly<Record<string, string>> | undefined
  /** Units of the `ResourceBudget` it holds while running; 1 by default. */
  readonly cost?: number | undefined
  /** The container image a container sidecar runs. */
  readonly image?: { readonly name: string; readonly tag: string } | undefined
}

/**
 * A running sidecar, valid until the scope that started it closes.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Handle extends Inspectable.Inspectable {
  readonly [HandleTypeId]: typeof HandleTypeId
  readonly kind: Backend.Kind
  readonly name: string
  readonly pid: number | undefined
  readonly ports: Readonly<Record<string, Ports.Port>>
  readonly endpoints: Readonly<Record<string, string>>
  readonly logs: Logs.Logs
  readonly exited: Effect.Effect<Readiness.Exited>
  /** Fails with `ProcessCrashed` when the sidecar exits unexpectedly; never completes otherwise. */
  readonly crashed: Effect.Effect<never, DevnetError.DevnetError>
  readonly memory: Effect.Effect<Option.Option<number>>
}

/**
 * Checks whether a value is a sidecar `Handle`.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isHandle = (u: unknown): u is Handle => Predicate.hasProperty(u, HandleTypeId)

const HandleProto = {
  ...Inspectable.BaseProto,
  [HandleTypeId]: HandleTypeId,
  toJSON(this: Handle) {
    return { _id: "Sidecar.Handle", kind: this.kind, name: this.name, pid: this.pid, endpoints: this.endpoints }
  }
}

/**
 * A handle from its fields, for sidecar services that do not go through `make`, such as the container sidecar.
 *
 * @internal
 */
export const makeHandle = (fields: Omit<Handle, typeof HandleTypeId | keyof Inspectable.Inspectable>): Handle =>
  Object.assign(Object.create(HandleProto), fields)

/**
 * Service that runs sidecars.
 *
 * @see {@link layerProcess} for local processes
 *
 * @stability unstable
 * @category services
 * @since 0.0.1
 */
export class Sidecar extends Context.Service<Sidecar, {
  readonly kind: Backend.Kind
  /** Starts a sidecar and waits until it is ready; it stops when the scope closes. */
  readonly run: (spec: Spec) => Effect.Effect<Handle, DevnetError.DevnetError, Scope.Scope>
}>()("devnet/Sidecar") {}

const binaryPath = (binary: Binary.Resolved | string) => Predicate.isString(binary) ? binary : binary.path

// A child that cannot bind its port prints Node's or Rust's address-in-use error; the port is the number after the
// last colon of the address when it is printed.
const addressInUse = /EADDRINUSE|address already in use/i
const addressPort = /(?:\d{1,3}(?:\.\d{1,3}){3}|\[[^\]]+\]|localhost):(\d+)/

/**
 * Builds a sidecar service from a launch primitive that starts one sidecar in the current scope.
 *
 * **Details**
 *
 * Ports are obtained before the launch (`"allocate"` holds its reservation until the scope closes, a fixed port is
 * checked) and passed to `command.args`; a `"discover"` port is read from the listening line. A child that fails
 * because its port is in use fails with `PortUnavailable` naming the port; the start is not retried.
 *
 * **Gotchas**
 *
 * Never call `run` inside the acquisition of `Effect.acquireRelease`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const make: (options: {
  readonly kind: Backend.Kind
  readonly launch: (
    spec: Spec,
    ports: Readonly<Record<string, Ports.Port>>
  ) => Effect.Effect<Backend.Raw, DevnetError.DevnetError, Scope.Scope>
}) => Effect.Effect<
  Sidecar["Service"],
  never,
  HttpClient.HttpClient | Ports.Ports | FileSystem.FileSystem | Path.Path
> = Effect.fnUntraced(function*(options) {
  const httpClient = yield* HttpClient.HttpClient
  const ports = yield* Ports.Ports
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const localHost = yield* Ports.LocalHost

  const failure = (spec: Spec, reason: DevnetError.Reason) =>
    new DevnetError.DevnetError({ module: "Sidecar", method: "run", chain: spec.chain, reason })

  const run = Effect.fnUntraced(function*(spec: Spec) {
    const entries = Object.entries(spec.ports)
    const discovered = entries.filter(([, mode]) => mode === "discover").map(([name]) => name)
    if (discovered.length > 1) {
      return yield* failure(
        spec,
        new DevnetError.InvalidConfig({
          path: `${spec.name}.ports`,
          description: `only one port can be discovered; ${discovered.join(", ")} are`
        })
      )
    }

    const known: Record<string, Ports.Port> = {}
    for (const [name, mode] of entries) {
      if (mode === "discover") continue
      known[name] = yield* (mode === "allocate" ? ports.allocate({ host: localHost }) : ports.check(mode)).pipe(
        Effect.mapError((error) => failure(spec, error.reason))
      )
    }

    const redaction = spec.redaction ?? Redaction.empty
    const args = spec.command.args(known)
    const argv = renderArgv(binaryPath(spec.command.binary), args, redaction)
    const stateDirectory = yield* Session.StateDirectory

    const allPorts = (logs: Logs.Logs) =>
      discovered.length === 0
        ? Effect.succeed(known)
        : Effect.map(
          discoverListening(logs, spec.name),
          (listening) => ({ ...known, [discovered[0]!]: listening.port })
        )
    const endpoint = (logs: Logs.Logs, name: string) =>
      Effect.flatMap(allPorts(logs), (final) => {
        const url = spec.endpoints(final, localHost)[name]
        return url === undefined
          ? Effect.fail(failure(
            spec,
            new DevnetError.InvalidConfig({
              path: `${spec.name}.endpoints`,
              description: `the readiness check uses endpoint "${name}", which endpoints does not define`
            })
          ))
          : Effect.succeed(url)
      })

    const supervised = yield* supervise({
      name: spec.name,
      chain: spec.chain,
      cost: spec.cost,
      redaction,
      launch: options.launch(spec, known),
      onLaunched: ProcessRegistry.pidFileHook({ fs, path, stateDirectory }, {
        name: spec.name,
        chain: spec.chain,
        binary: binaryPath(spec.command.binary),
        argv,
        labels: spec.labels
      }),
      endpoint,
      readiness: spec.readiness
    }).pipe(
      Effect.provideService(HttpClient.HttpClient, httpClient),
      Effect.catchReason("DevnetError", "ProcessCrashed", (reason, error) => {
        const line = reason.outputTail.find((line) => addressInUse.test(line))
        if (line === undefined) return Effect.fail(error)
        const printed = addressPort.exec(line)?.[1]
        const port = printed === undefined ? Object.values(known)[0] ?? 0 : Number(printed)
        return Effect.fail(failure(spec, new DevnetError.PortUnavailable({ host: localHost, port, cause: error })))
      })
    )
    const final = yield* allPorts(supervised.logs)

    const handle = Object.create(HandleProto)
    handle.kind = options.kind
    handle.name = spec.name
    handle.pid = supervised.pid
    handle.ports = final
    handle.endpoints = spec.endpoints(final, localHost)
    handle.logs = supervised.logs
    handle.exited = supervised.exited
    handle.crashed = supervised.crashed
    handle.memory = supervised.memory
    return handle as Handle
  })

  return Sidecar.of({ kind: options.kind, run })
})

/**
 * Provides a `Sidecar` service that runs sidecars as local processes, each in its own process group.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layerProcess: Layer.Layer<
  Sidecar,
  never,
  ChildProcessSpawner.ChildProcessSpawner | HttpClient.HttpClient | Ports.Ports | FileSystem.FileSystem | Path.Path
> = Layer.effect(
  Sidecar,
  Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    return yield* make({
      kind: "process",
      launch: (spec, ports) =>
        ProcessLaunch.launch({
          name: spec.name,
          chain: spec.chain,
          command: binaryPath(spec.command.binary),
          args: spec.command.args(ports),
          env: spec.command.env,
          cwd: spec.command.cwd
        }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner))
    })
  })
)

/**
 * A sidecar that can be stopped and started again in place.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Restartable {
  /** The running sidecar. */
  readonly current: Effect.Effect<Handle>
  /** Stops the running sidecar and waits for it to exit, then starts a fresh one and waits until it is ready. */
  readonly restart: Effect.Effect<Handle, DevnetError.DevnetError>
}

/**
 * Runs a sidecar that can be restarted, such as a bundler that must forget its mempool after a chain revert. The
 * current sidecar stops when the scope closes.
 *
 * **Gotchas**
 *
 * Allocated ports are allocated again on every start, so a restarted sidecar may listen on other ports; read them
 * from the handle `restart` returns.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const restartable: (spec: Spec) => Effect.Effect<Restartable, DevnetError.DevnetError, Sidecar | Scope.Scope> =
  Effect.fnUntraced(function*(spec) {
    const sidecar = yield* Sidecar
    const lock = yield* Semaphore.make(1)

    const start = Effect.gen(function*() {
      const scope = yield* Scope.make()
      const handle = yield* Effect.onError(
        Scope.provide(scope)(sidecar.run(spec)),
        (cause) => Scope.close(scope, Exit.failCause(cause))
      )
      return { scope, handle }
    })

    let running = yield* start
    yield* Effect.addFinalizer(() => Effect.suspend(() => Scope.close(running.scope, Exit.void)))

    return {
      current: Effect.sync(() => running.handle),
      restart: lock.withPermit(Effect.gen(function*() {
        yield* Scope.close(running.scope, Exit.void)
        running = yield* start
        return running.handle
      }))
    }
  })
