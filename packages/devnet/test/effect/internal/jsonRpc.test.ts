import { assert, describe, it } from "@effect/vitest"
import * as JsonRpc from "devnet/effect/internal/jsonRpc"
import * as Effect from "effect/Effect"
import * as http from "node:http"

// Answers every request with `body` until the scope closes.
const serve = (body: string) =>
  Effect.acquireRelease(
    Effect.callback<http.Server>((resume) => {
      const server = http.createServer((_request, response) => response.end(body))
      server.listen({ host: "127.0.0.1", port: 0 }, () => resume(Effect.succeed(server)))
    }),
    (server) => Effect.callback<void>((resume) => void server.close(() => resume(Effect.void)))
  ).pipe(Effect.map((server) => `http://127.0.0.1:${(server.address() as { readonly port: number }).port}`))

const failure = (description: string, cause: unknown) => ({ description, cause })

describe("jsonRpc", () => {
  describe("call", () => {
    it.live("returns the result", () =>
      Effect.gen(function*() {
        const url = yield* serve(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x1" }))
        assert.strictEqual(yield* JsonRpc.call(url, "eth_chainId", [], failure), "0x1")
      }).pipe(Effect.scoped))

    it.live("fails with the server's error message", () =>
      Effect.gen(function*() {
        const url = yield* serve(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32601, message: "nope" } }))
        const error = yield* Effect.flip(JsonRpc.call(url, "eth_chainId", [], failure))
        assert.strictEqual(error.description, "nope")
      }).pipe(Effect.scoped))

    it.live("describes a body that is not JSON", () =>
      Effect.gen(function*() {
        const url = yield* serve("not json")
        const error = yield* Effect.flip(JsonRpc.call(url, "eth_chainId", [], failure))
        assert.instanceOf(error.cause, SyntaxError)
        assert.strictEqual(error.description, error.cause.message)
      }).pipe(Effect.scoped))
  })
})
