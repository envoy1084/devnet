/**
 * @since 0.0.1
 */
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import type * as Tracer from "effect/Tracer"
import { AsyncLocalStorage } from "node:async_hooks"

import type { RequestHook } from "../../viem/transport.ts"

/**
 * Whether every JSON-RPC request of a chain gets its own `rpc <method>` span, under the span of the `use` that
 * sent it. Off by default: a span per request is noisy, and costs a little per request.
 *
 * @internal
 */
export const RpcTracing: Context.Reference<boolean> = Context.Reference<boolean>("devnet/Devnet/RpcTracing", {
  defaultValue: () => false
})

/**
 * The span of the `use` whose Promise code is running, so the transport's hook can parent request spans on it.
 *
 * @internal
 */
export const currentUseSpan = new AsyncLocalStorage<Tracer.AnySpan>()

class RequestFailed extends Data.TaggedError("RequestFailed")<{ readonly cause: unknown }> {}

/**
 * A transport hook that runs each request in an `rpc <method>` span, with the services of `context` (the
 * user's tracer). A request outside any `use` gets a root span.
 *
 * @internal
 */
export const tracingHook = (context: Context.Context<never>, chain: string): RequestHook => async (call, next) => {
  const parent = currentUseSpan.getStore()
  const exit = await Effect.runPromiseExitWith(context)(
    Effect.tryPromise({ try: next, catch: (cause) => new RequestFailed({ cause }) }).pipe(
      Effect.withSpan(`rpc ${call.method}`, {
        kind: "client",
        ...(parent === undefined ? {} : { parent }),
        attributes: { "rpc.system": "jsonrpc", "rpc.method": call.method, "devnet.chain": chain }
      })
    )
  )
  if (Exit.isSuccess(exit)) return exit.value
  const failure = Cause.squash(exit.cause)
  // The transport's own rejection, unwrapped, so callers see the error viem threw.
  throw failure instanceof RequestFailed ? failure.cause : failure
}
