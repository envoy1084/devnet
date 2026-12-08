/**
 * The dev bundler's view of its chain: raw JSON-RPC requests, and calls whose revert is a result, not a failure.
 *
 * @since 0.0.1
 */
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import type { Client, Hex } from "viem"

import { type BundlerRpcError, internal } from "./errors.ts"

/** The revert data in a viem error chain, if any. */
const revertDataOf = (error: unknown): Hex | undefined => {
  for (let cause = error; typeof cause === "object" && cause !== null;) {
    const data = (cause as { readonly data?: unknown }).data
    if (typeof data === "string" && data.startsWith("0x")) return data as Hex
    if (typeof data === "object" && data !== null) {
      const nested = (data as { readonly data?: unknown }).data
      if (typeof nested === "string" && nested.startsWith("0x")) return nested as Hex
    }
    cause = (cause as { readonly cause?: unknown }).cause
  }
  return undefined
}

const isRevert = (error: unknown): boolean => {
  for (let cause = error; typeof cause === "object" && cause !== null;) {
    const { code, message } = cause as { readonly code?: unknown; readonly message?: unknown }
    if (code === 3 || (typeof message === "string" && /execution reverted|revert/i.test(message))) return true
    cause = (cause as { readonly cause?: unknown }).cause
  }
  return false
}

class NodeFailure extends Data.TaggedError("NodeFailure")<{ readonly error: unknown }> {}

const messageOf = (error: unknown) => {
  if (!(error instanceof Error)) return String(error)
  const { details, shortMessage } = error as { readonly shortMessage?: string; readonly details?: string }
  return details === undefined || details === "" ? shortMessage ?? error.message : details
}

/**
 * A JSON-RPC request to the chain, without viem's formatting: the bundler keeps node objects raw. Any failure is an
 * internal error (`-32603`): the node is not supposed to fail.
 *
 * @internal
 */
export const request = <A>(
  client: Client,
  method: string,
  params: ReadonlyArray<unknown> = []
): Effect.Effect<A, BundlerRpcError> =>
  Effect.tryPromise({
    try: () => client.request({ method, params } as never, { retryCount: 0 }) as Promise<A>,
    catch: (error) => internal(`${method}: ${messageOf(error)}`, revertDataOf(error))
  })

/**
 * The outcome of a call that may revert.
 *
 * @internal
 */
export type Outcome =
  | { readonly status: "success"; readonly data: Hex }
  | { readonly status: "reverted"; readonly data: Hex; readonly message: string }

/**
 * A JSON-RPC call (`eth_call`, `debug_traceCall`, …) whose revert is an outcome; other failures are internal errors.
 *
 * @internal
 */
export const attempt = <A extends Hex = Hex>(
  client: Client,
  method: string,
  params: ReadonlyArray<unknown>
): Effect.Effect<
  { readonly status: "success"; readonly data: A } | Extract<Outcome, { status: "reverted" }>,
  BundlerRpcError
> =>
  Effect.tryPromise({
    try: () => client.request({ method, params } as never, { retryCount: 0 }) as Promise<A>,
    catch: (error) => new NodeFailure({ error })
  }).pipe(
    Effect.map((data) => ({ status: "success" as const, data })),
    Effect.catch(({ error }) =>
      isRevert(error)
        ? Effect.succeed({ status: "reverted" as const, data: revertDataOf(error) ?? "0x", message: messageOf(error) })
        : Effect.fail(internal(`${method}: ${messageOf(error)}`, revertDataOf(error)))
    )
  )
