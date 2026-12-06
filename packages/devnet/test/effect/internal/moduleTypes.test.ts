import { assert, describe, it } from "@effect/vitest"

import { module } from "devnet/effect/internal/moduleTypes"

const counter = module({ name: "counter", chains: ["l1"], setup: async () => ({ count: 1 }) })

describe("module", () => {
  it("as renames and keeps chains and setup", () => {
    const renamed = counter.as("other")
    assert.strictEqual(renamed.name, "other")
    assert.deepStrictEqual(renamed.chains, ["l1"])
    assert.strictEqual(counter.name, "counter")
  })

  it("on retargets and keeps the name", () => {
    const moved = counter.on("l1", "l2")
    assert.strictEqual(moved.name, "counter")
    assert.deepStrictEqual(moved.chains, ["l1", "l2"])
    assert.strictEqual(moved._tag, "SetupModule")
  })
})
