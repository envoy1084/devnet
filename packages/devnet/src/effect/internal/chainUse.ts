/**
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type { Client } from "viem"

import type { TransportHandle } from "../../viem/transport.ts"
import * as DevnetError from "../DevnetError.ts"
import { currentUseSpan } from "./rpcTracing.ts"
import { isViemError, toReason, type ViemError } from "./viemError.ts"

/**
 * The chain name a client's devnet transport records, if it has one.
 *
 * @internal
 */
export const chainOf = (client: Client): string | undefined =>
  (client.transport as { readonly devnet?: TransportHandle }).devnet?.chain

/**
 * Runs viem calls as an effect.
 *
 * **Details**
 *
 * `f` gets a scope of the client bound to the fiber's abort signal, so interrupting the effect aborts in-flight
 * requests and stops viem's polling. A viem error fails with a `DevnetError` whose reason is mapped from it (a revert
 * is `ContractReverted`, a refused transaction `TransactionRejected`, …); anything else `f` throws, such as a
 * `TypeError`, is a defect. The effect runs in a `viem.<operation>` span.
 *
 * @internal
 */
export const use = <C extends Client, A>(
  client: C,
  f: (client: C, signal: AbortSignal) => Promise<A>,
  operation = "use"
): Effect.Effect<A, DevnetError.DevnetError> => {
  const chain = chainOf(client)
  const fail = (cause: ViemError) =>
    Effect.fail(
      new DevnetError.DevnetError({ module: "Chain", method: operation, chain, reason: toReason(cause, operation) })
    )
  // A rejection that is not a viem error stays a rejection, which `Effect.promise` turns into a defect.
  // The span is in AsyncLocalStorage while `f` runs, so per-request spans (`RpcTracing`) nest under it.
  return Effect.flatMap(Effect.currentSpan.pipe(Effect.option), (span) =>
    Effect.promise((signal) => {
      const run = () => f(client.scope({ signal }) as C, signal)
      const promise = span._tag === "Some" ? currentUseSpan.run(span.value, run) : run()
      return promise.then(
        Effect.succeed,
        (cause: unknown) => isViemError(cause) ? fail(cause) : Promise.reject(cause)
      )
    })).pipe(
      Effect.flatten,
      Effect.withSpan(`viem.${operation}`, {
        kind: "client",
        attributes: chain === undefined ? {} : { "devnet.chain": chain }
      })
    )
}
