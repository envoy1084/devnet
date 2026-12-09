/**
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import type * as HttpClientError from "effect/http/HttpClientError"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Predicate from "effect/Predicate"

/**
 * The answer to one JSON-RPC request: its `result`, or the node's `error`.
 *
 * @internal
 */
export type Outcome =
  | { readonly _tag: "Result"; readonly result: unknown }
  | { readonly _tag: "Error"; readonly code: number; readonly message: string }

/**
 * Sends one JSON-RPC request over HTTP. A JSON body that is neither a result nor an error is
 * reported as error -32700; a body that is not JSON fails like a transport error.
 *
 * @internal
 */
export const request = (
  url: string,
  method: string,
  params: ReadonlyArray<unknown>
): Effect.Effect<Outcome, HttpClientError.HttpClientError, HttpClient.HttpClient> =>
  HttpClient.execute(
    HttpClientRequest.post(url).pipe(HttpClientRequest.bodyJsonUnsafe({ jsonrpc: "2.0", id: 1, method, params }))
  ).pipe(
    Effect.flatMap((response) => response.json),
    Effect.map((body): Outcome => {
      if (Predicate.hasProperty(body, "result")) return { _tag: "Result", result: body.result }
      if (Predicate.hasProperty(body, "error") && Predicate.isObject(body.error)) {
        const error = body.error as { readonly code?: unknown; readonly message?: unknown }
        return {
          _tag: "Error",
          code: Predicate.isNumber(error.code) ? error.code : -32603,
          message: Predicate.isString(error.message) ? error.message : "unknown error"
        }
      }
      return { _tag: "Error", code: -32700, message: "the response is not a JSON-RPC response" }
    })
  )

/**
 * Sends one JSON-RPC request with `fetch` and returns its `result`, for callers without an `HttpClient`. A transport
 * failure, a body that is not JSON and the server's `error` all fail with `onFailure(description, cause)`.
 *
 * @internal
 */
export const call = <E>(
  url: string,
  method: string,
  params: ReadonlyArray<unknown>,
  onFailure: (description: string, cause: unknown) => E
): Effect.Effect<unknown, E> =>
  Effect.tryPromise({
    try: async () => {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
      })
      const reply = (await response.json()) as {
        readonly result?: unknown
        readonly error?: { readonly message: string }
      }
      if (reply.error !== undefined) throw new Error(reply.error.message)
      return reply.result
    },
    catch: (cause) => onFailure(cause instanceof Error ? cause.message : String(cause), cause)
  })
