import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { aa } from "devnet/modules/aa"
import { privateKeyToAccount } from "viem/accounts"

const recipient = "0x00000000000000000000000000000000000000f7"

describe("aa (Promise)", () => {
  it("sends a sponsored operation, and a test's policy ends with its isolation", async () => {
    await using devnet = await createDevnet(
      defineDevnet({ id: "promise-aa", chains: { l1: ethereum() }, modules: [aa({ chains: ["l1"] })] }),
      { handleSignals: false }
    )
    const owner = privateKeyToAccount(`0x${"e7".padStart(64, "0")}`)
    const account = await devnet.l1.aa.accounts.simple({ owner })
    const { receipt } = await devnet.l1.aa.sendUserOperation({
      account,
      calls: [{ to: recipient, value: BigInt(0) }],
      sponsor: true
    })

    {
      await using _isolation = await devnet.isolate()
      await devnet.l1.aa.paymaster!.setPolicy({ id: "devnet", sponsor: "never" })
      const refused = await devnet.l1.aa
        .sendUserOperation({ account, calls: [{ to: recipient, value: BigInt(0) }], sponsor: true })
        .then(() => undefined, (error: unknown) => error as Error)
      assert.include(String(refused?.message), "devnet")
    }
    const entryPoints = await devnet.l1.aa.bundler!.client().request({ method: "eth_supportedEntryPoints" })
    const again = await devnet.l1.aa.sendUserOperation({
      account,
      calls: [{ to: recipient, value: BigInt(0) }],
      sponsor: true
    })

    assert.isTrue(receipt.success)
    assert.lengthOf(entryPoints, 4)
    assert.isTrue(again.receipt.success)
    assert.strictEqual((await fetch(new URL("/health", devnet.l1.aa.paymaster!.url))).status, 200)
  })
})
