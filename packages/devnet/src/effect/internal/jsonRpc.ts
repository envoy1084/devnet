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
