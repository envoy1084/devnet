import * as JsonRpc from "devnet/effect/internal/jsonRpc"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"

/** Sends one JSON-RPC request and returns its result; a node error or an unreachable node is a defect. */
export const rpc = (url: string, method: string, params: ReadonlyArray<unknown> = []): Effect.Effect<unknown> =>
  JsonRpc.request(url, method, params).pipe(
    Effect.flatMap((outcome) =>
      outcome._tag === "Result"
        ? Effect.succeed(outcome.result)
        : Effect.die(new Error(`${method} failed with ${outcome.code}: ${outcome.message}`))
    ),
    Effect.provide(FetchHttpClient.layer),
    Effect.orDie
  )

/** Sends an empty POST to `path` and returns the response's text. */
export const post = (url: string, path: string): Effect.Effect<string> =>
  HttpClient.execute(HttpClientRequest.post(new URL(path, url))).pipe(
    Effect.flatMap((response) => response.text),
    Effect.provide(FetchHttpClient.layer),
    Effect.orDie
  )

/** Sends a GET to `path` and returns the response's status. */
export const status = (url: string, path: string): Effect.Effect<number> =>
  HttpClient.execute(HttpClientRequest.get(new URL(path, url))).pipe(
    Effect.map((response) => response.status),
    Effect.provide(FetchHttpClient.layer),
    Effect.orDie
  )

/** Whether nothing accepts connections at `url` any more. */
export const isRefused = (url: string): Effect.Effect<boolean> =>
  HttpClient.execute(HttpClientRequest.get(url)).pipe(
    Effect.as(false),
    Effect.catch(() => Effect.succeed(true)),
    Effect.provide(FetchHttpClient.layer)
  )
