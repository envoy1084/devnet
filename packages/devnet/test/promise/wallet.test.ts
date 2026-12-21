import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { DevnetError } from "devnet/effect"
import { safe as safeContracts } from "devnet/modules/safe"

const alice = "0x00000000000000000000000000000000000a11ce"

describe("chain wallet", () => {
  it("runs calls on its client through use, and rejects a refused send with a DevnetError", async () => {
    await using devnet = await createDevnet(defineDevnet({ id: "promise-wallet", chains: { l1: ethereum() } }), {
      handleSignals: false
    })
    const wallet = devnet.l1.wallet(devnet.accounts[1]!, { atomic: true, rejectAfter: 1 })
    // Destructured before any send: the array is live, so it shows the requests sent later.
    const { requests } = wallet

    const status = await wallet.use(async (client) => {
      const { id } = await client.sendCalls({
        calls: [{ to: alice, value: BigInt(1) }, { to: alice, value: BigInt(2) }]
      })
      return client.waitForCallsStatus({ id })
    })
    const refused = await wallet.use((client) => client.sendTransaction({ to: alice, value: BigInt(1) })).then(
      () => undefined,
      (error: unknown) => error
    )

    assert.strictEqual(status.status, "success")
    assert.strictEqual(await devnet.l1.client.getBalance({ address: alice }), BigInt(3))
    assert.instanceOf(refused, DevnetError.DevnetError)
    assert.deepInclude((refused as DevnetError.DevnetError).reason, { _tag: "RpcFailed", code: 4001 })
    assert.includeMembers([...requests], ["wallet_sendCalls", "eth_sendTransaction"])
  })

  it("proposes through a Safe wallet and executes with the owners' promises", async () => {
    await using devnet = await createDevnet(
      defineDevnet({
        id: "promise-safe-wallet",
        chains: { l1: ethereum() },
        modules: [safeContracts({ chains: ["l1"], versions: ["1.4.1"] })]
      }),
      { handleSignals: false }
    )
    const [owner, other] = [devnet.accounts[1]!, devnet.accounts[2]!]
    const safe = await devnet.l1.safeWallet({ owners: [owner, other], threshold: 2 })
    await devnet.l1.setBalance({ address: safe.address, value: BigInt(5) })

    const safeTxHash = await safe.use((client) => client.sendTransaction({ to: alice, value: BigInt(5) }))
    await safe.confirm(safeTxHash, other.address)
    const executed = await safe.execute(safeTxHash)

    assert.deepInclude(executed, { safeTxHash, status: "success" })
    assert.strictEqual(await devnet.l1.client.getBalance({ address: alice }), BigInt(5))
  })
})
