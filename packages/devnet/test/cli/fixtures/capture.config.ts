import { defineDevnet, ethereum } from "devnet"
import { capture } from "devnet/modules/capture"
import { type Address, encodeFunctionData } from "viem"

import { tokenAbi } from "../../fixtures/contracts/token.ts"

// The fork comes from the environment, as a real project's RPC URL would; `devnet capture --load-env` loads it.
const token = (process.env.CAPTURE_TOKEN ?? "0x0000000000000000000000000000000000000001") as Address

// The target starts at the fork block's time, as `devnet capture` requires; without it the chain starts at devnet's
// default genesis.
const time = process.env.CAPTURE_TIME

export default defineDevnet({
  id: "cli-capture",
  chains: {
    l1: ethereum(time === undefined ? {} : { anvil: { chain: { genesisTimestamp: BigInt(time) } } })
  },
  modules: [
    capture({
      chains: ["l1"],
      fork: {
        url: process.env.CAPTURE_RPC ?? "http://127.0.0.1:1",
        blockNumber: BigInt(process.env.CAPTURE_BLOCK ?? "1")
      },
      samples: [{
        label: "total supply",
        to: token,
        data: encodeFunctionData({ abi: tokenAbi, functionName: "totalSupply" })
      }],
      contracts: { token: { address: token, abi: tokenAbi } }
    })
  ]
})
