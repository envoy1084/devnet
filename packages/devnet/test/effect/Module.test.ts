import { assert, describe, it } from "@effect/vitest"
import * as DevnetError from "devnet/effect/DevnetError"
import * as Module from "devnet/effect/Module"
import * as Effect from "effect/Effect"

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

  it("ModuleFailed names the start and attach phases", () => {
    const failed = new DevnetError.ModuleFailed({ module: "sidecar", chain: "l1", phase: "Start", cause: "boom" })
    assert.include(failed.message, "start")
    assert.include(
      new DevnetError.ModuleFailed({ module: "sidecar", phase: "Attach", cause: "boom" }).message,
      "attach"
    )
  })
})
