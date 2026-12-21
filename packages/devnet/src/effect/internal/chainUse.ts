/**
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type { Client } from "viem"

import { decodeRevertData, getRevertData } from "../../viem/decode.ts"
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

// A revert viem could not decode (an estimate that reverted, before any trace) is decoded with the client's ABI
// registry, so the error names the custom error or reason a mined revert would.
const decoded = (reason: DevnetError.Reason, cause: ViemError, client: Client): DevnetError.Reason => {
  if (reason._tag !== "ContractReverted" || reason.errorName !== undefined) return reason
  const data = reason.data ?? getRevertData(cause)
  if (data === undefined) return reason
  const revert = decodeRevertData(data as `0x${string}`, {
    client,
    ...(reason.address === undefined ? {} : { address: reason.address as `0x${string}` })
  })
  if (revert.kind !== "custom" && revert.kind !== "reason") return reason
  return new DevnetError.ContractReverted({
    address: reason.address,
    label: reason.label ?? (revert.kind === "custom" ? revert.contract : undefined),
    functionName: reason.functionName,
    errorName: revert.kind === "custom" ? revert.errorName : undefined,
    args: revert.kind === "custom" ? revert.args : reason.args,
    reason: revert.kind === "reason" ? revert.reason : reason.reason,
    data,
    trace: reason.trace,
    cause: reason.cause
  })
}

/**
 * Runs viem calls as an effect.
 *
 * **Details**
 *
 * `f` gets a scope of the client bound to the fiber's abort signal, so interrupting the effect aborts in-flight
 * requests and stops viem's polling. A viem error fails with a `DevnetError` whose reason is mapped from it (a revert
 * is `ContractReverted`, a refused transaction `TransactionRejected`, …), or with the `DevnetError` in its cause
 * chain when it has one; anything else `f` throws, such as a `TypeError`, is a defect. The effect runs in a `viem.<operation>` span.
 *
 * @internal
 */
export const use = <C extends Client, A>(
  client: C,
  f: (client: C, signal: AbortSignal) => Promise<A>,
  operation = "use"
): Effect.Effect<A, DevnetError.DevnetError> => {
  const chain = chainOf(client)
  const fail = (cause: ViemError) => {
    // A devnet hook viem called (a capture's CCIP-Read replay) failed with its own error: that error is the failure.
    const inner = cause.walk(DevnetError.isDevnetError)
    if (DevnetError.isDevnetError(inner)) return Effect.fail(inner)
    return Effect.fail(
      new DevnetError.DevnetError({
        module: "Chain",
        method: operation,
        chain,
        reason: decoded(toReason(cause, operation), cause, client)
      })
    )
  }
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

/**
 * Sends one JSON-RPC request through `use`, for the methods viem's actions do not cover (`anvil_*`, `evm_*`).
 *
 * @internal
 */
export const request = <A = unknown>(
  client: Client,
  method: string,
  params: ReadonlyArray<unknown> = []
): Effect.Effect<A, DevnetError.DevnetError> =>
  use(client, (scoped) => scoped.request({ method: method as never, params: params as never }) as Promise<A>)
