import { assert, describe, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { encodeFunctionData, erc20Abi } from "viem"

import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { capture } from "devnet/modules/capture"

import { anvilServices } from "../anvil.test-utils.ts"

// Opt-in: captures from Ethereum mainnet at DEVNET_TEST_ETH_RPC, which must serve the pinned block's state (an
// archive node). Skipped without one, so CI never reaches the network.
const url = process.env["DEVNET_TEST_ETH_RPC"]

const dai = "0x6B175474E89094C44Da98b954EedeAC495271d0F"
const blockNumber = BigInt(21_000_000)

class Mainnet extends Devnet.make("capture-mainnet").add({ l1: Chain.ethereum() }).enable(
  capture({
    chains: ["l1"],
    fork: { url: url ?? "", blockNumber },
    samples: [{
      label: "dai supply",
      to: dai,
      data: encodeFunctionData({ abi: erc20Abi, functionName: "totalSupply" })
    }],
    contracts: { dai: { address: dai, abi: erc20Abi } }
  })
) {}

describe.skipIf(url === undefined)("capture from mainnet", () => {
  layer(Layer.provideMerge(Devnet.layer(Mainnet), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("copies a mainnet contract that answers its sample and its constants", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Mainnet, "l1")
          const [symbol, supply] = yield* l1.use(() =>
            Promise.all([l1.capture.dai.read.symbol(), l1.capture.dai.read.totalSupply()])
          )

          const { timestamp, ...pinned } = l1.capture.source
          assert.deepStrictEqual(pinned, { chainId: 1, blockNumber })
          assert.isTrue(timestamp !== undefined && timestamp > BigInt(0))
          assert.strictEqual(symbol, "DAI")
          assert.strictEqual(supply, BigInt("3370089997030586507634466071"))
        }))
    }
  )
})
