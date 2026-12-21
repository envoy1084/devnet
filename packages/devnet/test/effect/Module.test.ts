import { assert, describe, it } from "@effect/vitest"
import * as Module from "devnet/effect/Module"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Scope from "effect/Scope"

import { isRefused, post } from "../http.test-utils.ts"

const greeter = Module.define()({
  name: "greeter",
  dependsOn: [{ name: "tokens" }],
  start: (_context, options: { readonly word: string }) =>
    Effect.succeed({ chain: (chain: string) => ({ greeting: `${options.word}, ${chain}` }) })
})

describe("Module", () => {
  describe("define", () => {
    it.effect("binds the options and chains, and start receives the options", () =>
      Effect.gen(function*() {
        const module = greeter({ chains: ["l1"], word: "hello" })
        const instance = yield* module.start({} as Module.StartContext)

        assert.strictEqual(module.name, "greeter")
        assert.strictEqual(module.identifier, "greeter")
        assert.deepStrictEqual(module.chains, ["l1"])
        assert.deepStrictEqual(module.dependsOn, [{ name: "tokens" }])
        assert.isUndefined(module.attach)
        assert.deepStrictEqual(instance.chain?.("l1"), { greeting: "hello, l1" })
        assert.isTrue(Module.isModule(module))
      }).pipe(Effect.scoped))

    it.effect("a module without start contributes nothing", () =>
      Effect.gen(function*() {
        const empty = Module.define()({ name: "empty", identifier: "test/empty" })({ chains: ["l1"] })

        assert.strictEqual(empty.identifier, "test/empty")
        assert.deepStrictEqual(yield* empty.start({} as Module.StartContext), {})
        assert.isFalse(Module.isModule({ name: "empty" }))
      }).pipe(Effect.scoped))
  })

  describe("serve", () => {
    it.live("answers on its URL until the scope closes", () =>
      Effect.gen(function*() {
        const scope = yield* Scope.make()
        const url = yield* Module.serve(Effect.succeed(HttpServerResponse.text("pong"))).pipe(Scope.provide(scope))

        assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
        assert.strictEqual(yield* post(url, "/ping"), "pong")
        yield* Scope.close(scope, Exit.void)
        assert.isTrue(yield* isRefused(url))
      }))

    it.live("logs the requests it served with requestLog, for any process to read", () =>
      Effect.gen(function*() {
        const url = yield* Module.serve(Effect.succeed(HttpServerResponse.text("pong")), { requestLog: true })

        const before = yield* Module.servedRequests(url)
        yield* post(url, "/dns/query")
        yield* post(url, "/dns/query?name=ens.domains")
        yield* post(url, "/eth")

        assert.deepStrictEqual(before, [])
        assert.deepStrictEqual(yield* Module.servedRequests(url), [
          { method: "POST", path: "/dns/query" },
          { method: "POST", path: "/dns/query?name=ens.domains" },
          { method: "POST", path: "/eth" }
        ])
      }).pipe(Effect.scoped))

    it.live("fails with PortUnavailable on a port in use", () =>
      Effect.gen(function*() {
        const url = yield* Module.serve(Effect.succeed(HttpServerResponse.text("pong")))
        const error = yield* Effect.flip(
          Module.serve(Effect.succeed(HttpServerResponse.text("pong")), { port: Number(new URL(url).port) })
        )

        assert.strictEqual(error.reason._tag, "PortUnavailable")
      }).pipe(Effect.scoped))
  })
})
