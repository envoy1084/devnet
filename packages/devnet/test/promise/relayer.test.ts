import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum, opStack } from "devnet"
import { opDeposits, opWithdrawals, relayer, superchain } from "devnet/modules/relayer"
import { parseEther } from "viem"
import { getL2TransactionHashes } from "viem/op-stack"

const op = superchain({ l2: [901] })
const config = defineDevnet({
  id: "promise-relayer",
  chains: { l1: ethereum(op.l1), op: opStack({ parent: "l1", ...op.l2[901] }) },
  modules: [relayer({ routes: [opDeposits({ from: "l1", to: "op" }), opWithdrawals({ from: "op", to: "l1" })] })]
})

describe("relayer (Promise)", () => {
  it("relays a viem deposit and a withdrawal, and streams its events", async () => {
    await using devnet = await createDevnet(config, { handleSignals: false })
    const account = devnet.l1.accounts[0]!
    const events = devnet.relayer.events()[Symbol.asyncIterator]()
    const first = events.next()

    const hash = await devnet.l1.client.depositTransaction({
      account,
      targetChain: devnet.op.chain as never,
      request: { to: account.address, mint: parseEther("1"), value: parseEther("1"), gas: BigInt(100_000) },
      chain: null
    })
    const receipt = await devnet.l1.client.waitForTransactionReceipt({ hash })
    const [delivery] = await devnet.relayer.flush()
    assert.strictEqual(delivery?.destinationTransactionHash, getL2TransactionHashes(receipt)[0])
    assert.strictEqual((await first).value?._tag, "MessageObserved")
    await events.return?.()

    const initiated = await devnet.op.client.initiateWithdrawal({
      account: devnet.op.accounts[0]!,
      request: { gas: BigInt(100_000), to: account.address, value: parseEther("0.1") },
      chain: null
    })
    await devnet.op.client.waitForTransactionReceipt({ hash: initiated })
    const [withdrawal] = await devnet.relayer.flush({ route: "op->l1" })
    assert.strictEqual(withdrawal?.receipt?.status, "success")
    assert.lengthOf(await devnet.relayer.pending(), 0)
  })

  it("rejects a waitFor with the signal's reason when it is aborted", async () => {
    await using devnet = await createDevnet(config, { handleSignals: false })
    const controller = new AbortController()
    const reason = new Error("stop waiting")
    const waiting = devnet.relayer.waitFor({ route: "l1->op" }, { timeout: "30 seconds", signal: controller.signal })
    controller.abort(reason)
    const rejection = await waiting.then(() => undefined, (error: unknown) => error)
    assert.strictEqual(rejection, reason)
  })
})
