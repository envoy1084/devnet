import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { parseEther } from "viem"

describe("devnet.accounts", () => {
  it("derive funds a key of a test's own; the accounts still read as the dev accounts", async () => {
    await using devnet = await createDevnet(defineDevnet({ id: "promise-accounts", chains: { l1: ethereum() } }), {
      handleSignals: false
    })
    const alice = await devnet.accounts.derive("alice")
    await devnet.l1.fund({ address: alice.address, ether: parseEther("2") })

    assert.strictEqual(await devnet.l1.client.getBalance({ address: alice.address }), parseEther("2"))
    assert.strictEqual((await devnet.accounts.derive("alice", { fund: false })).address, alice.address)
    assert.deepStrictEqual(Object.keys(devnet.accounts), devnet.accounts.map((_, index) => String(index)))
  })
})
