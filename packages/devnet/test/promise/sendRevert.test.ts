import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { DevnetError } from "devnet/effect"
import { encodeFunctionData } from "viem"

import { errorsAbi, errorsBytecode } from "../fixtures/contracts/errors.ts"

describe("send without gas", () => {
  // viem's estimate fails before the transaction is sent, with revert data it cannot decode; the handle decodes it with
  // the chain's ABI registry, as it does a mined revert.
  it("names the custom error a reverting estimate returned", async () => {
    await using devnet = await createDevnet(defineDevnet({ id: "send-revert", chains: { l1: ethereum() } }), {
      handleSignals: false
    })
    const hash = await devnet.l1.client.deployContract({ abi: errorsAbi, bytecode: errorsBytecode, chain: null })
    const { contractAddress } = await devnet.l1.client.waitForTransactionReceipt({ hash })
    await devnet.l1.label({ address: contractAddress!, label: "Errors", abi: errorsAbi })

    const failure = await devnet.l1.send({
      account: devnet.accounts[0]!,
      to: contractAddress!,
      data: encodeFunctionData({ abi: errorsAbi, functionName: "custom", args: [BigInt(1), BigInt(2)] })
    }).catch((error: unknown) => error)

    assert.instanceOf(failure, DevnetError.DevnetError)
    const reason = (failure as DevnetError.DevnetError).reason
    assert.strictEqual(reason._tag, "ContractReverted")
    if (reason._tag !== "ContractReverted") return
    assert.strictEqual(reason.errorName, "Insufficient")
    assert.deepStrictEqual(reason.args, [BigInt(1), BigInt(2)])
  })
})
