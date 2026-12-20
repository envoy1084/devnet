/**
 * Serving an HTTP app on a local port for as long as the scope lives, and the JSON-RPC app devnet's in-process
 * services answer with.
 *
 * @since 0.0.1
 */
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer"
import * as Effect from "effect/Effect"
import type { ServeError } from "effect/http/HttpServerError"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import type * as Scope from "effect/Scope"
import * as Http from "node:http"

/**
 * Serves `app` on `host` and `port` (0 picks a free one) until the scope closes; the base URL it answers on.
 *
 * @internal
 */
export const listen = Effect.fnUntraced(function*<E, R>(
  app: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
  options: { readonly port: number; readonly host: string }
): Effect.fn.Return<string, ServeError, Exclude<R, HttpServerRequest.HttpServerRequest> | Scope.Scope> {
  const server = yield* NodeHttpServer.make(() => Http.createServer(), { port: options.port, host: options.host })
  yield* server.serve(app)
  return `http://${options.host}:${(server.address as { readonly port: number }).port}`
})

/**
 * JSON-RPC over HTTP: a POSTed request or batch is answered by `respond`; a body that is not JSON gets -32700, one
 * not sent as `application/json` gets 415; GET answers 200 for health checks.
 *
 * @internal
 */
export const jsonRpcApp = Effect.fnUntraced(function*(respond: (body: unknown) => Effect.Effect<unknown>) {
  const request = yield* HttpServerRequest.HttpServerRequest
  if (request.method === "GET") return HttpServerResponse.text("ok")
  // A web page cannot send this content type to another origin without a preflight, which this server never
  // answers: a site open in the developer's browser cannot drive the bundler or the paymaster.
  if (!(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
    return HttpServerResponse.text("devnet: JSON-RPC requests must be sent as application/json", { status: 415 })
  }
  const body = yield* request.json.pipe(Effect.option)
  if (body._tag === "None") {
    return HttpServerResponse.jsonUnsafe({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } })
  }
  return HttpServerResponse.jsonUnsafe(yield* respond(body.value))
})
