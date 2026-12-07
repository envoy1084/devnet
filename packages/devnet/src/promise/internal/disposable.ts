/**
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Scope from "effect/Scope"

import type { CallOptions } from "../types.ts"
import { type FacadeState, run } from "./runtime.ts"

/**
 * Runs a scoped effect for a Promise member and returns its value with `[Symbol.asyncDispose]`, which closes the
 * scope. The scope is a child of the handle's, so `stop` closes any that are still open.
 *
 * @internal
 */
export const toAsyncDisposable = async <A extends object, E>(
  state: FacadeState,
  method: string,
  effect: Effect.Effect<A, E, Scope.Scope>,
  options?: CallOptions
): Promise<A & AsyncDisposable> => {
  const { scope, value } = await run(
    state,
    method,
    Effect.gen(function*() {
      const scope = yield* Scope.fork(state.scope)
      const value = yield* effect.pipe(
        Effect.provideService(Scope.Scope, scope),
        Effect.onError(() => Scope.close(scope, Exit.void))
      )
      return { scope, value }
    }),
    options
  )
  return {
    ...value,
    [Symbol.asyncDispose]: () => state.runtime.runPromise(Scope.close(scope, Exit.void))
  }
}
