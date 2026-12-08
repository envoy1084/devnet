/**
 * One HTTP server per chain for `aa`'s in-process services: the bundler at `/bundler`, the paymaster at
 * `/paymaster`, and `GET /health`, on `127.0.0.1` and a free port.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"

import * as DevnetError from "../../../effect/DevnetError.ts"
import { listen } from "../../../effect/internal/httpListen.ts"

const host = "127.0.0.1"

/**
 * Serves `routes` with a health check until the scope closes; the server's base URL.
 *
 * @internal
 */
export const serve = Effect.fnUntraced(
  function*(routes: ReadonlyArray<Layer.Layer<never, never, HttpRouter.HttpRouter>>) {
    const app = yield* HttpRouter.toHttpEffect(
      Layer.mergeAll(HttpRouter.add("GET", "/health", HttpServerResponse.text("ok")), ...routes)
    )
    return yield* listen(app, { port: 0, host })
  },
  Effect.mapError((cause) =>
    new DevnetError.DevnetError({
      module: "aa",
      method: "start",
      reason: new DevnetError.PortUnavailable({ host, port: 0, cause })
    })
  )
)
