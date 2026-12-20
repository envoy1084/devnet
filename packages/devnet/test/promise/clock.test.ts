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

  it("moves one chain with chain, or through that chain's clock", async () => {
    await using devnet = await createDevnet(
      defineDevnet({ id: "promise-chain-clock", chains: { l1: ethereum(), l2: ethereum({ timestampInterval: 2 }) } }),
      { handleSignals: false }
    )
    const start = await devnet.clock.now()
    const ahead = await devnet.clock.advance("1 hour", { chain: "l2" })
    await devnet.l1.clock.warp(new Date(Number(ahead + BigInt(60)) * 1000))
    const later = await devnet.l2.clock.advance("1 minute")

    assert.strictEqual(ahead, start + BigInt(3600))
    assert.strictEqual(await devnet.l1.clock.now(), ahead + BigInt(60))
    assert.strictEqual(later, ahead + BigInt(60))
    assert.strictEqual(await devnet.clock.now({ chain: "l2" }), later)
  })
})
