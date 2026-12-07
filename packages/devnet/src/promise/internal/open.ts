/**
 * @since 0.0.1
 */
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as ManagedRuntime from "effect/ManagedRuntime"
import * as References from "effect/References"
import * as Scope from "effect/Scope"

import * as Devnet from "../../effect/Devnet.ts"
import type * as DevnetError from "../../effect/DevnetError.ts"
import type { DevnetHandle } from "../../effect/internal/surface.ts"
import { makeDevnetHandle } from "../handle.ts"
import { type FacadeState, settle } from "./runtime.ts"
import { register } from "./signals.ts"

/**
 * The options every Promise devnet constructor takes.
 *
 * @since 0.0.1
 */
export interface OpenOptions {
  /** Cancels startup only: it rejects with `signal.reason` and stops what had started. */
  readonly signal?: AbortSignal | undefined
  /** Stop the devnet on SIGINT and SIGTERM, then let the signal end the process. `true` by default. */
  readonly handleSignals?: boolean | undefined
  /** Where the devnet keeps its files (`Devnet.DataDir`). */
  readonly dataDir?: string | undefined
  /** How many chains and modules start at once (`Devnet.Concurrency`). */
  readonly concurrency?: number | "unbounded" | undefined
  /** The least severe log entry printed: `"warn"` by default. */
  readonly logLevel?: "none" | "error" | "warn" | "info" | "debug" | undefined
}

const logLevels = { none: "None", error: "Error", warn: "Warn", info: "Info", debug: "Debug" } as const

const references = (options: OpenOptions) =>
  Layer.mergeAll(
    Layer.succeed(References.MinimumLogLevel, logLevels[options.logLevel ?? "warn"]),
    options.dataDir === undefined ? Layer.empty : Layer.succeed(Devnet.DataDir, options.dataDir),
    options.concurrency === undefined ? Layer.empty : Layer.succeed(Devnet.Concurrency, options.concurrency)
  )

/**
 * Starts a devnet layer behind a Promise handle: one runtime per handle, built here so a startup failure or abort
 * rejects from this call and leaves nothing running.
 *
 * @internal
 */
export const open = async <D extends Devnet.Devnet.Any>(
  devnet: D,
  layer: Layer.Layer<any, DevnetError.DevnetError>,
  method: string,
  options: OpenOptions = {}
): Promise<DevnetHandle<D>> => {
  const { signal } = options
  if (signal?.aborted === true) throw signal.reason
  const runtime = ManagedRuntime.make(Layer.provide(layer, references(options)))
  const built = await runtime.runPromiseExit(runtime.contextEffect, { signal })
  if (Exit.isFailure(built)) {
    // Aborting the call does not stop the runtime's own build: dispose it, so nothing that started is left.
    await runtime.dispose()
    // A failed exit always throws.
    return settle(built as Exit.Exit<never, unknown>, { id: devnet.identifier, method, signal, stopped: false })
  }
  const handle = Context.get(built.value as Context.Context<never>, Devnet.tag(devnet) as never) as Devnet.Handle<D>
  const state: FacadeState = {
    id: devnet.identifier,
    runtime,
    closed: Deferred.makeUnsafe<void>(),
    scope: await runtime.runPromise(Scope.make()),
    transports: Object.values(
      (handle as unknown as { readonly chains: Readonly<Record<string, { readonly transport: never }>> }).chains
    ).map((chain) => chain.transport),
    stopping: new AbortController(),
    onStopped: [],
    phase: "running",
    stopPromise: undefined
  }
  if (options.handleSignals !== false) register(state)
  return makeDevnetHandle(state, handle)
}
