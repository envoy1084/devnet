import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum } from "devnet"

describe("devnet.clock", () => {
  it("advances and warps every chain, and is not an own key of the handle", async () => {
    await using devnet = await createDevnet(
      defineDevnet({ id: "promise-clock", chains: { l1: ethereum(), l2: ethereum({ timestampInterval: 2 }) } }),
      { handleSignals: false }
    )
    const start = await devnet.clock.now()
    const advanced = await devnet.clock.advance("1 hour")
    await devnet.clock.warp(new Date(Number(advanced + BigInt(60)) * 1000))
    const [l1, l2] = await Promise.all([devnet.clock.now(), devnet.clock.now({ chain: "l2" })])

    assert.strictEqual(advanced, start + BigInt(3600))
    assert.deepStrictEqual([l1, l2], [advanced + BigInt(60), advanced + BigInt(60)])
    assert.deepStrictEqual(Object.keys(devnet), ["id", "chains", "accounts", "clientDefaults", "l1", "l2"])
  })
})
