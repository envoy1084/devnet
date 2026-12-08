import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum, tempo } from "devnet"
import { privateKeyToAccount } from "viem/accounts"

const pathUsd = "0x20c0000000000000000000000000000000000000"

describe("tempo (Promise)", () => {
  it("funds fee tokens and sponsors until the sponsor is disposed", async () => {
    await using devnet = await createDevnet(
      defineDevnet({ id: "promise-tempo", chains: { pay: tempo(), l1: ethereum() } }),
      { handleSignals: false }
    )
    const holder = privateKeyToAccount(`0x${"d4".padStart(64, "0")}`).address
    const sponsor = privateKeyToAccount(`0x${"e5".padStart(64, "0")}`)
    const funded = await devnet.pay.tempo.fundFeeToken({ to: holder, amount: BigInt(11) })
    const during = await (async () => {
      await using change = await devnet.pay.tempo.withFeePayer(sponsor)
      assert.isUndefined(change.previous)
      return devnet.pay.tempo.feePayer()
    })()

    assert.deepStrictEqual(funded, { token: pathUsd, balance: BigInt(11) })
    assert.strictEqual(during?.address, sponsor.address)
    assert.isUndefined(await devnet.pay.tempo.feePayer())
    assert.notProperty(devnet.l1, "tempo")
  })
})
