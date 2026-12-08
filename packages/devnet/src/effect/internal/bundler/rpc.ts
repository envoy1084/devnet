/**
 * JSON-RPC framing for the dev bundler: single requests and batches (answered in order), errors with their codes,
 * bigints as hex quantities.
 *
 * @since 0.0.1
 */
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import { custom, toHex, type Transport } from "viem"

import { type BundlerRpcError, codes } from "./errors.ts"

type Handle = (method: string, params: ReadonlyArray<unknown>) => Effect.Effect<unknown, BundlerRpcError>

interface Envelope {
  readonly jsonrpc: "2.0"
  readonly id: unknown
  readonly result?: unknown
  readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown }
}

/**
 * A value as JSON-RPC carries it: bigints become hex quantities.
 *
 * @internal
 */
export const toJson = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (_key, field) => (typeof field === "bigint" ? toHex(field) : field)))

const one = (handle: Handle, request: unknown): Effect.Effect<Envelope> => {
  const id = typeof request === "object" && request !== null ? (request as { readonly id?: unknown }).id ?? null : null
  const { method, params } = (request ?? {}) as { readonly method?: unknown; readonly params?: unknown }
  if (typeof method !== "string" || (params !== undefined && !Array.isArray(params))) {
    return Effect.succeed({ jsonrpc: "2.0", id, error: { code: -32600, message: "invalid JSON-RPC request" } })
  }
  return handle(method, (params as ReadonlyArray<unknown> | undefined) ?? []).pipe(
    Effect.map((result): Envelope => ({ jsonrpc: "2.0", id, result: toJson(result) })),
    Effect.catchCause((cause): Effect.Effect<Envelope> => {
      const failure = Cause.findErrorOption(cause)
      if (failure._tag === "Some") {
        const { code, data, message } = failure.value
        return Effect.succeed({
          jsonrpc: "2.0",
          id,
          error: { code, message, ...(data === undefined ? {} : { data: toJson(data) }) }
        })
      }
      return Effect.as(
        Effect.logError("devnet: the dev bundler failed a request", cause),
        { jsonrpc: "2.0", id, error: { code: codes.internal, message: Cause.pretty(cause).split("\n")[0]! } }
      )
    })
  )
}

/**
 * Answers a JSON-RPC body: one request, or a batch in order.
 *
 * @internal
 */
export const answer = (handle: Handle, body: unknown): Effect.Effect<Envelope | ReadonlyArray<Envelope>> =>
  Array.isArray(body) ? Effect.forEach(body, (request) => one(handle, request)) : one(handle, body)

/**
 * A viem transport that answers in process with `handle`: no HTTP hop, no retries; a JSON-RPC error is thrown as an
 * `Error` carrying its `code` and `data`, as viem's HTTP transport would.
 *
 * @internal
 */
export const transportOf = (handle: Handle): Transport =>
  custom({
    request: ({ method, params }) =>
      Effect.runPromise(one(handle, { jsonrpc: "2.0", id: 0, method, params })).then(({ error, result }) => {
        if (error !== undefined) throw Object.assign(new Error(error.message), error)
        return result
      })
  }, { retryCount: 0 })
