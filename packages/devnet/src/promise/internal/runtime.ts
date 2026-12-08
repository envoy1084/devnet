/**
 * @since 0.0.1
 */
import * as Cause from "effect/Cause"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import type * as ManagedRuntime from "effect/ManagedRuntime"
import * as Scope from "effect/Scope"

import * as DevnetError from "../../effect/DevnetError.ts"
import type { TransportHandle } from "../../viem/transport.ts"
import type { CallOptions } from "../types.ts"

/**
 * The state behind one Promise handle: its runtime, and what `stop` ends.
 *
 * @internal
 */
export interface FacadeState {
  readonly id: string
  readonly runtime: ManagedRuntime.ManagedRuntime<any, DevnetError.DevnetError>
  /** Completed when `stop` begins; iterators end on it. */
  readonly closed: Deferred.Deferred<void>
  /** The parent of the scopes `toAsyncDisposable` opens. */
  readonly scope: Scope.Closeable
  readonly transports: ReadonlyArray<TransportHandle>
  /** Aborted when `stop` begins, so calls in flight are interrupted. */
  readonly stopping: AbortController
  /** Run once the handle has stopped, such as unregistering from the signal hook. */
  readonly onStopped: Array<() => void>
  phase: "running" | "stopping" | "stopped"
  stopPromise: Promise<void> | undefined
  /** Aborts every call alongside the call's own signal, such as the running test's signal. */
  bound?: AbortSignal | undefined
}

/** @internal */
export const disposed = (state: { readonly id: string }, method: string): DevnetError.DevnetError =>
  new DevnetError.DevnetError({ module: "Devnet", method, reason: new DevnetError.Disposed({ devnet: state.id }) })

const aborted = (method: string): DevnetError.DevnetError =>
  new DevnetError.DevnetError({ module: "Devnet", method, reason: new DevnetError.Aborted({}) })

/**
 * Turns the exit of an effect run behind a Promise into a value or a rejection, never a bare string or a generic
 * interruption: the effect's own error, the caller's `signal.reason` on abort, `Disposed` when the handle stopped,
 * `Aborted` otherwise, and a defect as an `Error`.
 *
 * @internal
 */
export const settle = <A>(
  exit: Exit.Exit<A, unknown>,
  context: {
    readonly id: string
    readonly method: string
    readonly signal: AbortSignal | undefined
    readonly stopped: boolean
  }
): A => {
  if (Exit.isSuccess(exit)) return exit.value
  const { cause } = exit
  if (Cause.hasFails(cause)) throw Cause.squash(cause)
  if (Cause.hasInterruptsOnly(cause)) {
    if (context.signal?.aborted === true) throw context.signal.reason
    throw context.stopped ? disposed(context, context.method) : aborted(context.method)
  }
  const defect = Cause.squash(cause)
  throw defect instanceof Error ? defect : new Error("devnet defect", { cause: defect })
}

/**
 * Runs an effect for a Promise member of a handle, under the rejection contract. The call aborts with its own signal
 * or the handle's bound one, whichever aborts first, and rejects with that signal's reason.
 *
 * @internal
 */
export const run = async <A, E>(
  state: FacadeState,
  method: string,
  effect: Effect.Effect<A, E, any>,
  options?: CallOptions
): Promise<A> => {
  if (state.phase !== "running") throw disposed(state, method)
  const signals = [options?.signal, state.bound].filter((signal) => signal !== undefined)
  const signal = signals.length > 1 ? AbortSignal.any(signals) : signals[0]
  if (signal?.aborted === true) throw signal.reason
  const combined = signal === undefined ? state.stopping.signal : AbortSignal.any([signal, state.stopping.signal])
  const exit = await state.runtime.runPromiseExit(effect, { signal: combined })
  return settle(exit, { id: state.id, method, signal, stopped: state.phase !== "running" })
}

/**
 * Stops a handle once; every call returns the same promise. Calls in flight are interrupted and iterators end, then
 * clients are closed (so no request reaches a port another process may take next), then the devnet's processes
 * stop.
 *
 * @internal
 */
export const stop = (state: FacadeState): Promise<void> =>
  state.stopPromise ??= (async () => {
    state.phase = "stopping"
    state.stopping.abort()
    Deferred.doneUnsafe(state.closed, Effect.void)
    for (const transport of state.transports) transport.close()
    await state.runtime.runPromise(Scope.close(state.scope, Exit.void))
    await state.runtime.dispose()
    state.phase = "stopped"
    for (const stopped of state.onStopped) stopped()
  })()
