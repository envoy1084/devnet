import { assert, describe, it } from "@effect/vitest"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"

import { base, ethereum, opStack } from "devnet/effect/internal/chainConfig"
import { chain, defineDevnet, isDevnet, make, module } from "devnet/effect/internal/declaration"
import { reservedChainNames, reservedModuleNames } from "devnet/effect/internal/reserved"

const chains = { l1: ethereum(), op: opStack({ chainId: 901, parent: "l1" }), app: base({ chainId: 8453 }) }

describe("declaration", () => {
  it("add and enable leave the receiver unchanged", () => {
    const empty = make("local")
    const withChains = empty.add(chains)
    assert.deepStrictEqual(Object.keys(empty.chains), [])
    assert.deepStrictEqual(Object.keys(withChains.chains), ["l1", "op", "app"])
    assert.strictEqual(withChains.enable().modules.length, 0)
    assert.notStrictEqual(withChains, empty)
  })

  it("record and builder produce structurally equal values", () => {
    const record = defineDevnet({ id: "local", chains })
    const builder = make("local").add(chains)
    assert.strictEqual(record.identifier, builder.identifier)
    assert.deepStrictEqual(record.chains, builder.chains)
    assert.deepStrictEqual(record.modules, builder.modules)
    assert.isTrue(isDevnet(record) && isDevnet(builder))
  })

  it("a declaration can be extended as a class", () => {
    class Local extends make("local").add(chains) {}
    assert.strictEqual(Local.identifier, "local")
    assert.deepStrictEqual(Object.keys(Local.chains), ["l1", "op", "app"])
  })

  it.effect("keys from separate calls share one context slot; devnets do not collide", () =>
    Effect.gen(function*() {
      const Local = make("local").add(chains)
      const Other = make("other").add(chains)
      const first = chain(Local, "op")
      const second = chain(Local, "op")
      const context = Context.make(first, { name: "op" } as never)
      assert.strictEqual(first.key, "devnet/Chain/local/op")
      assert.strictEqual(Context.getOption(context, second)._tag, "Some")
      assert.strictEqual(Context.getOption(context, chain(Other, "op"))._tag, "None")
    }))

  it("module keys include the devnet, chain and module", () => {
    const Local = make("local").add(chains)
    assert.strictEqual(module(Local as never, "op" as never, "tokens" as never).key, "devnet/Module/local/op/tokens")
  })

  it("reserved name lists are unique strings", () => {
    assert.strictEqual(new Set(reservedChainNames).size, reservedChainNames.length)
    assert.strictEqual(new Set(reservedModuleNames).size, reservedModuleNames.length)
    assert.isTrue(reservedChainNames.includes("then"))
  })
})
