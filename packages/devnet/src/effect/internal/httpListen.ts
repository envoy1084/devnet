/**
 * Serving an HTTP app on a local port for as long as the scope lives.
 *
 * @since 0.0.1
 */
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer"
import * as Effect from "effect/Effect"
import type * as HttpServerRequest from "effect/http/HttpServerRequest"
import type * as HttpServerResponse from "effect/http/HttpServerResponse"
import type * as Scope from "effect/Scope"
import * as Http from "node:http"

/**
 * Serves `app` on `host` and `port` (0 picks a free one) until the scope closes; the base URL it answers on.
 *
 * @internal
 */
export const listen = Effect.fnUntraced(function*<E>(
  app: Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    E,
    HttpServerRequest.HttpServerRequest | Scope.Scope
  >,
  options: { readonly port: number; readonly host: string }
) {
  const server = yield* NodeHttpServer.make(() => Http.createServer(), { port: options.port, host: options.host })
  yield* server.serve(app)
  return `http://${options.host}:${(server.address as { readonly port: number }).port}`
})
