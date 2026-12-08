import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

import { defineModule, module } from "devnet"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { runtimeOf } from "devnet/effect/internal/setupModule"
import * as SetupModule from "devnet/effect/SetupModule"

const counter = module({ name: "counter", chains: ["l1"], setup: async () => ({ count: 1 }) })

const Options = Schema.Struct({
  symbol: Schema.String,
  decimals: Schema.Number.pipe(Schema.withDecodingDefaultKey(Effect.succeed(18)))
})

const token = defineModule({
  name: "token",
  identifier: "test/token",
  version: "1.0.0",
  options: Options,
  setup: async (_ctx, options) => ({ symbol: options.symbol })
})

describe("SetupModule", () => {
  describe("module", () => {
    it("versions an inline module by the text of its setup", () => {
      const edited = module({ name: "counter", chains: ["l1"], setup: async () => ({ count: 2 }) })
      const same = module({ name: "counter", chains: ["l2"], setup: async () => ({ count: 1 }) })

      assert.match(counter.version, /^setup:[0-9a-f]{64}$/)
      assert.notStrictEqual(edited.version, counter.version)
      assert.strictEqual(same.version, counter.version)
      assert.strictEqual(module({ name: "pinned", chains: ["l1"], version: "2", setup: async () => ({}) }).version, "2")
    })

    it("as renames and keeps the identifier, chains and setup", () => {
      const renamed = counter.as("other")

      assert.strictEqual(renamed.name, "other")
      assert.strictEqual(renamed.identifier, "counter")
      assert.deepStrictEqual(renamed.chains, ["l1"])
      assert.strictEqual(runtimeOf(renamed).setup, runtimeOf(counter).setup)
      assert.strictEqual(counter.name, "counter")
    })

    it("on retargets and keeps the name", () => {
      const moved = counter.on("l1", "l2")

      assert.strictEqual(moved.name, "counter")
      assert.deepStrictEqual(moved.chains, ["l1", "l2"])
      assert.isTrue(SetupModule.isSetupModule(moved))
    })
  })

  describe("defineModule", () => {
    it("decodes options at the call and keeps their encoded form with defaults", () => {
      const usdc = token({ chains: ["l1"], symbol: "USDC" })

      assert.deepStrictEqual(runtimeOf(usdc).options, { symbol: "USDC", decimals: 18 })
      assert.deepStrictEqual(runtimeOf(usdc).encodedOptions, { symbol: "USDC", decimals: 18 })
      assert.strictEqual(usdc.identifier, "test/token")
      assert.strictEqual(usdc.version, "1.0.0")
    })

    it("throws at the call when options do not decode", () => {
      assert.throws(() => token({ chains: ["l1"], symbol: 1 } as never), /symbol/)
    })

    it("gives a ref that names the module", () => {
      assert.strictEqual(token.ref.name, "token")
    })
  })

  describe("optional", () => {
    it("marks a dependency as optional", () => {
      assert.isTrue(SetupModule.optional(token.ref).optional)
      assert.isUndefined(token.ref.optional)
    })
  })

  describe("validation", () => {
    const local = () => Devnet.make("local").add({ l1: Chain.ethereum(), l2: Chain.ethereum() })

    it("rejects a module enabled twice under one name", () => {
      assert.throws(
        () => local().enable(token({ chains: ["l1"], symbol: "A" }), token({ chains: ["l1"], symbol: "B" }) as never),
        /module name "token" is used twice/
      )
      local().enable(token({ chains: ["l1"], symbol: "A" }), token({ chains: ["l1"], symbol: "B" }).as("token2"))
    })

    it("rejects a dependency missing on one of the module's chains", () => {
      const user = module({ name: "user", chains: ["l1", "l2"], dependsOn: [counter], setup: async () => ({}) })

      assert.throws(
        () => local().enable(counter, user as never),
        /module "user" depends on "counter", which is not enabled on chain "l2"/
      )
    })

    it("accepts an optional dependency missing on a chain", () => {
      const user = module({
        name: "user",
        chains: ["l1", "l2"],
        dependsOn: [SetupModule.optional(counter)],
        setup: async () => ({})
      })

      assert.deepStrictEqual(local().enable(counter, user).modules.map((m) => m.name), ["counter", "user"])
    })
  })
})
