import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum, tempo } from "devnet"
import { privateKeyToAccount } from "viem/accounts"
import { Actions } from "viem/tempo"

const pathUsd = "0x20c0000000000000000000000000000000000000"
const alphaUsd = "0x20c0000000000000000000000000000000000001"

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

  it("sets fee tokens and liquidity, reads finalizations and classifies transactions", async () => {
    await using devnet = await createDevnet(
      defineDevnet({ id: "promise-tempo-fees", chains: { pay: tempo() } }),
      { handleSignals: false }
    )
    const validator = privateKeyToAccount(`0x${"f6".padStart(64, "0")}`).address
    const sender = privateKeyToAccount(`0x${"a7".padStart(64, "0")}`)
    const pool = () =>
      devnet.pay.use((client) => Actions.amm.getPool(client, { userToken: alphaUsd, validatorToken: pathUsd }))
    const before = await pool()
    await devnet.pay.tempo.setValidatorFeeToken({ validator, token: alphaUsd })
    await devnet.pay.tempo.setFeeAmmLiquidity({ userToken: alphaUsd, validatorToken: pathUsd, amount: BigInt(8) })
    await devnet.pay.mine()
    const height = await devnet.pay.use((client) => client.getBlockNumber())
    const serializedTransaction = await sender.signTransaction({
      chainId: devnet.pay.chainId,
      type: "eip1559",
      to: sender.address,
      nonce: 0,
      gas: BigInt(21_000),
      maxFeePerGas: BigInt(1),
      maxPriorityFeePerGas: BigInt(1)
    })

    const token = await devnet.pay.use((client) => Actions.fee.getValidatorToken(client, { validator }))
    assert.strictEqual(token?.address.toLowerCase(), alphaUsd)
    assert.strictEqual((await pool()).reserveValidatorToken - before.reserveValidatorToken, BigInt(8))
    assert.deepStrictEqual(
      await devnet.pay.tempo.getFinalization({ height }),
      await devnet.pay.tempo.getFinalization()
    )
    assert.deepStrictEqual(await devnet.pay.tempo.classifyTransaction({ serializedTransaction }), {
      lane: "general",
      payment: false,
      reason: "not_payment_lane"
    })
  })
})
