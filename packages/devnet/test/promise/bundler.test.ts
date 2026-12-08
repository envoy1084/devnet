import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { createDevBundler, type DevBundlerHandle } from "devnet/bundler"
import { http, parseEther } from "viem"
import { createBundlerClient } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import { aaContracts, simpleAccount } from "../effect/bundler/bundler.test-utils.ts"
import { isRefused } from "./promise.test-utils.ts"

const recipient = "0x00000000000000000000000000000000000000ef"

describe("createDevBundler", () => {
  it("bundles over HTTP for a devnet chain, and stops when disposed", async () => {
    await using devnet = await createDevnet(
      defineDevnet({ id: "promise-bundler", chains: { l1: ethereum() }, modules: [aaContracts(["l1"])] }),
      { handleSignals: false }
    )
    let stopped: DevBundlerHandle
    let url: string
    {
      await using bundler = await createDevBundler({ rpc: devnet.l1 })
      stopped = bundler
      url = bundler.url!
      const account = await simpleAccount(devnet.l1.client, "0.7", privateKeyToAccount(`0x${"f1".padStart(64, "0")}`))
      await devnet.l1.setBalance({ address: account.address, value: parseEther("10") })
      const bundlerClient = createBundlerClient({ client: devnet.l1.client, account, transport: http(url) })
      const hash = await bundlerClient.sendUserOperation({ calls: [{ to: recipient, value: parseEther("1") }] })

      assert.isTrue((await bundlerClient.getUserOperationReceipt({ hash })).success)
      assert.strictEqual(await devnet.l1.client.getBalance({ address: recipient }), parseEther("1"))
      assert.deepStrictEqual(await bundler.dumpMempool(), [])
    }

    assert.isTrue(await isRefused(url))
    const late = await stopped.flush().then(() => undefined, (cause: unknown) => cause)
    assert.strictEqual((late as { readonly reason?: { readonly _tag: string } }).reason?._tag, "Disposed")
  })

  it("rejects with a DevnetError when nothing answers at the URL", async () => {
    const error = await createDevBundler({ rpc: "http://127.0.0.1:1" }).then(() => undefined, (cause) => cause)

    assert.strictEqual((error as { readonly _tag?: string })._tag, "DevnetError")
  })
})
