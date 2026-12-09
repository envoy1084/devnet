/**
 * Backends run the chain nodes of a devnet.
 *
 * A backend starts one node from a `Spec` (binary, arguments, port, readiness check) and hands back a `NodeHandle`
 * that is valid until the starting scope closes. The process backend runs nodes as local processes; a container
 * backend runs them in Docker. Every backend shares the same supervision: output captured in `Logs` from the first
 * byte, readiness raced against the process's exit, crashes reported as `ProcessCrashed`, and the whole process
 * group stopped when the scope closes.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import type * as Duration from "effect/Duration"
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
import * as Queue from "effect/Queue"
import type * as Redacted from "effect/Redacted"
import * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"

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

const NodeHandleTypeId = "~devnet/effect/Backend/NodeHandle"

/**
 * The kind of a backend: `"process"` runs local processes, `"container"` runs Docker containers.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Kind = "process" | "container" | (string & {})

/**
 * Which backend runs a chain, carried as data by its declaration, such as `ethereum({ backend: Container.anvil() })`.
 * A chain without one runs on the default backend (local processes).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Ref {
  readonly _tag: "BackendRef"
  readonly kind: Kind
  /** The node software the backend runs, such as `"anvil"`. */
  readonly engine: "anvil" | (string & {})
  /** The image of a container backend, pinned by digest. */
  readonly image?: string | undefined
  /** The chain id an engine always runs, such as 1337 for the real Tempo node; the chain's own otherwise. */
  readonly chainId?: number | undefined
  /** The engine's command line, for engines other than anvil, whose arguments devnet does not build. */
  readonly args?: ReadonlyArray<string> | undefined
  /** Whether devnet prepares the node after it starts, for engines that need it (nitro's chain owner). */
  readonly init?: boolean | undefined
}

/**
 * How to start one chain node, independent of the backend.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Spec {
  /** The node software, such as `"anvil"`; a backend only starts engines it supports. */
  readonly engine: "anvil" | (string & {})
  /** The process name in logs, errors and pid files. */
  readonly name: string
  /** The chain the node serves. */
  readonly chain: string
  readonly binary: Binary.Resolved
  readonly args: ReadonlyArray<string | Redacted.Redacted<string>>
  readonly env?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
  readonly cwd?: string | undefined
  /** `Discover` reads the port from the node's listening line; `Fixed` checks the port is free first. */
  readonly port: { readonly _tag: "Discover" } | { readonly _tag: "Fixed"; readonly port: number }
  readonly readiness: Readiness.Readiness
  /** Secrets to keep out of the node's logs and errors, such as a fork URL. */
  readonly redaction?: Redaction.Redaction | undefined
  readonly labels?: Readonly<Record<string, string>> | undefined
  /** Units of the `ResourceBudget` the node holds while it runs; 1 by default. */
  readonly cost?: number | undefined
  /** The backend the chain asked for; none runs it on the default one. */
  readonly backend?: Ref | undefined
}

/**
 * A running chain node, valid until the scope that started it closes.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface NodeHandle extends Inspectable.Inspectable {
  readonly [NodeHandleTypeId]: typeof NodeHandleTypeId
  readonly kind: Kind
  readonly name: string
  readonly chain: string
  readonly pid: number | undefined
  readonly port: number
  readonly rpcUrl: string
  readonly wsUrl: string
  readonly logs: Logs.Logs
  /** The command line with secrets redacted, for manifests and errors. */
  readonly argv: ReadonlyArray<string>
  /** When the node was started, in epoch milliseconds. */
  readonly startedAt: number
  /** Completes when the node exits for any reason, including teardown. */
  readonly exited: Effect.Effect<Readiness.Exited>
  /** Fails with `ProcessCrashed` when the node exits unexpectedly; never completes otherwise. */
  readonly crashed: Effect.Effect<never, DevnetError.DevnetError>
  readonly isRunning: Effect.Effect<boolean>
  /** Resident memory in bytes; none when the platform cannot tell. */
  readonly memory: Effect.Effect<Option.Option<number>>
}

/**
 * Checks whether a value is a `NodeHandle`.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isNodeHandle = (u: unknown): u is NodeHandle => Predicate.hasProperty(u, NodeHandleTypeId)

const NodeHandleProto = {
  ...Inspectable.BaseProto,
  [NodeHandleTypeId]: NodeHandleTypeId,
  toJSON(this: NodeHandle) {
    return {
      _id: "NodeHandle",
      kind: this.kind,
      name: this.name,
      chain: this.chain,
      pid: this.pid,
      rpcUrl: this.rpcUrl,
      argv: this.argv
    }
  }
}

/**
 * What a launch primitive returns: the process's output streams, its exit, and probes. `make` derives the rest.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Raw {
  readonly pid: number | undefined
  readonly stdout: Stream.Stream<Uint8Array, unknown>
  readonly stderr: Stream.Stream<Uint8Array, unknown>
  /** Completes, never fails, when the process exits for any reason. */
  readonly exit: Effect.Effect<Readiness.Exited>
  readonly isRunning: Effect.Effect<boolean>
  readonly memory: Effect.Effect<Option.Option<number>>
  /** Where the node listens when the launch already knows, such as a container's published port. */
  readonly listening?: Ports.Listening | undefined
}

/**
 * Service that starts chain nodes.
 *
 * @see {@link layerProcess} for local processes
 *
 * @stability unstable
 * @category services
 * @since 0.0.1
 */
export class Backend extends Context.Service<Backend, {
  readonly kind: Kind
  /** Whether this backend can start nodes of an engine. */
  readonly supports: (engine: string) => boolean
  /** Starts a node and waits until it is ready; the node stops when the scope closes. */
  readonly start: (spec: Spec) => Effect.Effect<NodeHandle, DevnetError.DevnetError, Scope.Scope>
}>()("devnet/Backend") {}

/**
 * How long a stopping process gets between `SIGTERM` and `SIGKILL`; 5 seconds by default, enough for anvil to
 * write its state dump.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const ForceKillAfter: Context.Reference<Duration.Input> = ProcessLaunch.ForceKillAfter

/**
 * Where pid files are written. `undefined` reads `DEVNET_STATE_DIR`, else `<tmpdir>/devnet-<uid>`.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const StateDirectory: Context.Reference<string | undefined> = Session.StateDirectory

/**
 * Whether `layerProcess` sweeps orphaned processes when it is built; `true` by default.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const SweepOnStart: Context.Reference<boolean> = Session.SweepOnStart

/**
 * What `sweep` did: processes killed, pid files removed because their process was already gone, and processes
 * left alone with the reason.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SweepReport {
  readonly killed: ReadonlyArray<{ readonly pid: number; readonly name: string; readonly session: string }>
  readonly removed: ReadonlyArray<string>
  readonly skipped: ReadonlyArray<{
    readonly pid: number
    readonly reason: "OwnerAlive" | "CommandMismatch" | "InvalidRecord" | "UnsupportedPlatform"
  }>
}

/**
 * Stops processes whose owning program died without stopping them, such as after a `SIGKILL`, and removes their
 * pid files.
 *
 * **Details**
 *
 * Every started process has a pid file in `StateDirectory`. A process is swept only when its owner is gone and its
 * command line still starts with the recorded binary, which guards against a reused pid. It gets `SIGTERM`, then
 * `SIGKILL` after `ForceKillAfter`. `dryRun` reports without killing or removing anything.
 *
 * **Gotchas**
 *
 * On Windows processes are reported as skipped and their pid files are kept.
 *
 * @stability unstable
 * @category utilities
 * @since 0.0.1
 */
export const sweep = (options?: { readonly dryRun?: boolean | undefined }): Effect.Effect<
  SweepReport,
  DevnetError.DevnetError,
  FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
> =>
  ProcessRegistry.sweep(options).pipe(
    Effect.mapError((cause) =>
      new DevnetError.DevnetError({
        module: "Backend",
        method: "sweep",
        reason: new DevnetError.InvalidConfig({ path: "DEVNET_STATE_DIR", description: cause.message })
      })
    )
  )

/**
 * Builds a backend from a launch primitive that starts one node in the current scope.
 *
 * **Details**
 *
 * `start` holds the node's cost in the `ResourceBudget`, captures its output in `Logs`, checks a fixed port or
 * discovers the bound port from the listening line, waits for the readiness check while racing the node's exit,
 * and returns a handle. A failure, a timeout or an interruption closes the scope, which stops the node.
 *
 * **Gotchas**
 *
 * - Never call `start` inside the acquisition of `Effect.acquireRelease`: acquisitions cannot be interrupted, so a
 *   timeout could not stop a hung start.
 * - A handle is valid only inside the scope that started it.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const make: (options: {
  readonly kind: Kind
  readonly supports: (engine: string) => boolean
  readonly launch: (spec: Spec) => Effect.Effect<Raw, DevnetError.DevnetError, Scope.Scope>
}) => Effect.Effect<
  Backend["Service"],
  never,
  HttpClient.HttpClient | Ports.Ports | FileSystem.FileSystem | Path.Path
> = Effect.fnUntraced(
  function*(options) {
    const httpClient = yield* HttpClient.HttpClient
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const ports = yield* Ports.Ports
    const localHost = yield* Ports.LocalHost

    const start = Effect.fnUntraced(function*(spec: Spec) {
      if (!options.supports(spec.engine)) {
        return yield* new DevnetError.DevnetError({
          module: "Backend",
          method: "start",
          chain: spec.chain,
          reason: new DevnetError.Unsupported({ capability: `engine ${spec.engine}`, backend: options.kind })
        })
      }

      const fixed = spec.port._tag === "Fixed"
        ? yield* Effect.mapError(
          ports.check(spec.port.port),
          (error) =>
            new DevnetError.DevnetError({ module: "Backend", method: "start", chain: spec.chain, reason: error.reason })
        )
        : undefined
      const redaction = spec.redaction ?? Redaction.empty
      let launched: Ports.Listening | undefined
      const address = (logs: Logs.Logs) => {
        if (launched !== undefined) return Effect.succeed(launched)
        return fixed === undefined
          ? discoverListening(logs, spec.name)
          : Effect.succeed<Ports.Listening>({ host: localHost, port: fixed })
      }

      const argv = renderArgv(spec.binary.path, spec.args, redaction)
      const stateDirectory = yield* Session.StateDirectory

      const supervised = yield* supervise({
        name: spec.name,
        chain: spec.chain,
        cost: spec.cost,
        redaction,
        launch: Effect.tap(options.launch(spec), (raw) => Effect.sync(() => (launched = raw.listening))),
        onLaunched: ProcessRegistry.pidFileHook({ fs, path, stateDirectory }, {
          name: spec.name,
          chain: spec.chain,
          binary: spec.binary.path,
          argv,
          labels: spec.labels
        }),
        endpoint: (logs) => Effect.map(address(logs), (listening) => Ports.toUrl(listening)),
        readiness: spec.readiness
      }).pipe(Effect.provideService(HttpClient.HttpClient, httpClient))
      const listening = yield* address(supervised.logs)

      const handle = Object.create(NodeHandleProto)
      handle.kind = options.kind
      handle.name = spec.name
      handle.chain = spec.chain
      handle.pid = supervised.pid
      handle.port = listening.port
      handle.rpcUrl = Ports.toUrl(listening)
      handle.wsUrl = Ports.toUrl(listening, { scheme: "ws" })
      handle.logs = supervised.logs
      handle.argv = argv
      handle.startedAt = supervised.startedAt
      handle.exited = supervised.exited
      handle.crashed = supervised.crashed
      handle.isRunning = supervised.isRunning
      handle.memory = supervised.memory
      return handle as NodeHandle
    })

    return Backend.of({ kind: options.kind, supports: options.supports, start })
  }
)

/**
 * Provides a `Backend` that runs anvil as local processes, each in its own process group.
 *
 * **Details**
 *
 * Building the layer sweeps processes orphaned by an earlier run in the background, unless `SweepOnStart` is
 * `false`.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layerProcess: Layer.Layer<
  Backend,
  never,
  ChildProcessSpawner.ChildProcessSpawner | HttpClient.HttpClient | Ports.Ports | FileSystem.FileSystem | Path.Path
> = Layer.effect(
  Backend,
  Effect.gen(function*() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    if (yield* SweepOnStart) {
      // In the background: a startup sweep must not delay the first chain.
      yield* Effect.forkScoped(
        sweep().pipe(
          Effect.tap((report) => Effect.logDebug("devnet: startup sweep", report)),
          Effect.catchCause((cause) => Effect.logWarning("devnet: startup sweep failed", cause))
        )
      )
    }
    return yield* make({
      kind: "process",
      supports: (engine) => engine === "anvil",
      launch: (spec) =>
        ProcessLaunch.launch({
          name: spec.name,
          chain: spec.chain,
          command: spec.binary.path,
          args: spec.args,
          env: spec.env,
          cwd: spec.cwd
        }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner))
    })
  })
)

/**
 * A pool of ready nodes started ahead of use.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Warm {
  /**
   * Takes a ready node, waiting while none is ready. The node then belongs to the caller's scope. A start that
   * failed in the background fails here, so a failure is never lost.
   */
  readonly take: Effect.Effect<NodeHandle, DevnetError.DevnetError, Scope.Scope>
  /** How many started nodes wait to be taken; a failed start counts until it is taken. */
  readonly ready: Effect.Effect<number>
  /** Completes when every start of the first batch has finished, ready or failed. */
  readonly filled: Effect.Effect<void>
}

interface Warmed {
  readonly scope: Scope.Closeable
  readonly exit: Exit.Exit<NodeHandle, DevnetError.DevnetError>
}

/**
 * Starts `size` nodes of a spec in the background and hands them out ready, so a test gets a fresh chain without
 * waiting for its start.
 *
 * **Details**
 *
 * Starts run concurrently within the `ResourceBudget`. With `refill` (the default), every `take` starts a
 * replacement. Closing the pool's scope stops the nodes nobody took; taken nodes live until their taker's scope
 * closes.
 *
 * **Gotchas**
 *
 * Ready nodes hold their cost in the budget while they wait, so a pool larger than the budget fills only as nodes
 * are taken and released.
 *
 * **Example** (A fresh anvil per test)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Backend } from "devnet/effect"
 *
 * declare const spec: Backend.Spec
 *
 * const program = Effect.gen(function*() {
 *   const pool = yield* Backend.prewarm(spec, { size: 4 })
 *   const node = yield* Effect.scoped(pool.take)
 *   return node.rpcUrl
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const prewarm: (spec: Spec, options: {
  readonly size: number
  readonly refill?: boolean | undefined
}) => Effect.Effect<Warm, never, Backend | Scope.Scope> = Effect.fnUntraced(function*(spec, options) {
  const backend = yield* Backend
  const pool = yield* Effect.scope
  const queue = yield* Queue.unbounded<Warmed>()
  const filled = yield* Deferred.make<void>()

  // Registered before any start is forked, so it runs after the starts were interrupted: nodes nobody took stop.
  yield* Effect.addFinalizer(() =>
    Effect.flatMap(
      // `clear` drains without waiting; `takeAll` would wait for an entry when the pool is empty.
      Queue.clear(queue),
      (left) => Effect.forEach(left, (warmed) => Scope.close(warmed.scope, Exit.void), { discard: true })
    )
  )

  const startOne = Effect.gen(function*() {
    const scope = yield* Scope.make()
    const exit = yield* Effect.exit(Scope.provide(scope)(backend.start(spec))).pipe(
      Effect.onInterrupt(() => Scope.close(scope, Exit.void))
    )
    if (Exit.isFailure(exit)) yield* Scope.close(scope, exit)
    yield* Queue.offer(queue, { scope, exit })
  })

  yield* Effect.forkIn(
    Effect.andThen(
      Effect.all(Array.from({ length: options.size }, () => startOne), { concurrency: "unbounded", discard: true }),
      Deferred.succeed(filled, undefined)
    ),
    pool
  )

  const take = Effect.gen(function*() {
    const warmed = yield* Queue.take(queue)
    if (options.refill !== false) yield* Effect.forkIn(startOne, pool)
    if (Exit.isFailure(warmed.exit)) return yield* warmed.exit
    yield* Effect.addFinalizer(() => Scope.close(warmed.scope, Exit.void))
    return warmed.exit.value
  })

  return { take, ready: Queue.size(queue), filled: Deferred.await(filled) }
})
