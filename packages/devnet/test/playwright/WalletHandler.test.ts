import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { makeWallet, type WalletEvent } from "devnet/playwright/internal/wallet"
import { encodeFunctionData, type Hex, parseEther, verifyMessage, verifyTypedData } from "viem"

import { innerAbi, innerBytecode } from "../fixtures/contracts/revert.ts"

const config = defineDevnet({ id: "wallet-handler", chains: { l1: ethereum(), l2: ethereum() } })

const typedData = {
  domain: { name: "Devnet", version: "1", chainId: 31337 },
  types: { Mail: [{ name: "contents", type: "string" }] },
  primaryType: "Mail",
  message: { contents: "hello" }
} as const

const setup = async (approval: "auto" | "manual", connected = false) => {
  const devnet = await createDevnet(config, { handleSignals: false })
  const events: Array<[WalletEvent, unknown]> = []
  const wallet = makeWallet({
    chains: Object.values(devnet.chains).map((chain) => ({
      name: chain.name,
      chainId: chain.chainId,
      rpcUrl: chain.rpcUrl
    })),
    chain: "l1",
    account: devnet.accounts[0]!,
    approval,
    connected,
    emit: async (event, payload) => void events.push([event, payload])
  })
  return {
    devnet,
    wallet,
    events,
    request: (method: string, params?: unknown) => wallet.handle("http://app.test", { method, params })
  }
}

describe("wallet handler", () => {
  it("connects, signs and sends a mined transaction in auto mode", async () => {
    const { devnet, events, request, wallet } = await setup("auto")
    await using _ = devnet
    assert.deepStrictEqual(await request("eth_accounts"), { result: [] })
    const unauthorized = await request("personal_sign", ["0x68656c6c6f", wallet.account.address])
    assert.strictEqual("error" in unauthorized && unauthorized.error.code, 4100)

    assert.deepStrictEqual(await request("eth_requestAccounts"), { result: [wallet.account.address] })
    assert.deepStrictEqual(events.map(([event]) => event), ["connect", "accountsChanged"])

    const signed = await request("personal_sign", ["0x68656c6c6f", wallet.account.address])
    assert.isTrue(
      await verifyMessage({
        address: wallet.account.address,
        message: "hello",
        signature: (signed as { result: Hex }).result
      })
    )
    const typed = await request("eth_signTypedData_v4", [wallet.account.address, JSON.stringify(typedData)])
    assert.isTrue(
      await verifyTypedData({
        ...typedData,
        address: wallet.account.address,
        signature: (typed as { result: Hex }).result
      })
    )

    const sent = await request("eth_sendTransaction", [{
      from: wallet.account.address,
      to: "0x00000000000000000000000000000000000000a1",
      value: "0x1"
    }])
    const receipt = await devnet.l1.client.getTransactionReceipt({ hash: (sent as { result: Hex }).result })
    assert.strictEqual(receipt.status, "success")
  })

  it("returns the decoded revert of a transaction that would fail", async () => {
    const { devnet, request } = await setup("auto", true)
    await using _ = devnet
    const deployed = await devnet.l1.client.deployContract({ abi: innerAbi, bytecode: innerBytecode, chain: null })
    const { contractAddress: reverter } = await devnet.l1.client.waitForTransactionReceipt({ hash: deployed })
    const failed = await request("eth_sendTransaction", [{
      to: reverter,
      data: encodeFunctionData({ abi: innerAbi, functionName: "fail", args: ["nope"] })
    }])
    assert.isTrue("error" in failed)
    if ("error" in failed) {
      assert.strictEqual(failed.error.code, 3)
      assert.include(failed.error.message, "nope")
    }
  })

  it("switches between devnet chains and refuses unknown ones", async () => {
    const { devnet, events, request, wallet } = await setup("auto", true)
    await using _ = devnet
    const l2 = devnet.l2.chainId
    assert.deepStrictEqual(await request("wallet_switchEthereumChain", [{ chainId: `0x${l2.toString(16)}` }]), {
      result: null
    })
    assert.strictEqual(wallet.chain, "l2")
    assert.deepStrictEqual(events.at(-1), ["chainChanged", `0x${l2.toString(16)}`])
    const unknown = await request("wallet_switchEthereumChain", [{ chainId: "0x1" }])
    assert.strictEqual("error" in unknown && unknown.error.code, 4902)
    assert.strictEqual("error" in (await request("eth_sign", [])) ? 4200 : 0, 4200)
  })

  it("sends EIP-5792 calls one by one and reports their status", async () => {
    const { devnet, request, wallet } = await setup("auto", true)
    await using _ = devnet
    const sent = await request("wallet_sendCalls", [{
      version: "2.0.0",
      chainId: `0x${devnet.l1.chainId.toString(16)}`,
      from: wallet.account.address,
      atomicRequired: false,
      calls: [{ to: "0x00000000000000000000000000000000000000c1", value: "0x1" }, {
        to: "0x00000000000000000000000000000000000000c2",
        value: "0x2"
      }]
    }])
    const { id } = (sent as { result: { id: Hex } }).result
    const status = (await request("wallet_getCallsStatus", [id]) as {
      result: { status: number; receipts: ReadonlyArray<unknown>; atomic: boolean }
    }).result
    assert.strictEqual(status.status, 200)
    assert.strictEqual(status.atomic, false)
    assert.lengthOf(status.receipts, 2)
  })

  it("queues requests in manual mode until the test approves or rejects them", async () => {
    const { devnet, request, wallet } = await setup("manual")
    await using _ = devnet
    const connecting = request("eth_requestAccounts")
    const pending = await wallet.waitForRequest({ method: "eth_requestAccounts" }, 5_000)
    assert.strictEqual(pending.method, "eth_requestAccounts")
    assert.deepStrictEqual(await wallet.approve(), [wallet.account.address])
    assert.deepStrictEqual(await connecting, { result: [wallet.account.address] })

    const sending = request("eth_sendTransaction", [{
      to: "0x00000000000000000000000000000000000000d1",
      value: parseEther("1").toString()
    }])
    await wallet.waitForRequest({ method: /^eth_send/ }, 5_000)
    await wallet.reject()
    const rejected = await sending
    assert.strictEqual("error" in rejected && rejected.error.code, 4001)

    const waited = await wallet.waitForRequest({ method: "personal_sign" }, 50).then(
      () => undefined,
      (error: Error) => error.message
    )
    assert.include(waited, "pending: none")
    assert.isAtLeast(wallet.requests.length, 2)
  })
})
