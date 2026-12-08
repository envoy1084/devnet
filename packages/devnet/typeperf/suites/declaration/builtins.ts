export * as warmUp from "./baseline.ts"

import { erc20Abi } from "viem"

import { base, ethereum, opStack } from "devnet/effect/internal/chainConfig"
import { defineDevnet } from "devnet/effect/internal/declaration"
import type { DevnetHandle } from "devnet/effect/internal/surface"
import { canonical } from "devnet/modules/canonical"
import { capture } from "devnet/modules/capture"
import { feeds } from "devnet/modules/feeds"
import { tokens } from "devnet/modules/tokens"

// The four built-in modules on three chains, and the members a test reaches for.
export const config = defineDevnet({
  chains: { l1: ethereum(), op: opStack({ chainId: 901, parent: "l1" }), app: base({ chainId: 8453 }) },
  modules: [
    canonical({ chains: ["l1", "op", "app"] }),
    tokens({
      chains: ["l1", "op", "app"],
      tokens: { USDC: { decimals: 6 }, DAI: { decimals: 18 }, WBTC: { decimals: 8 } }
    }),
    feeds({
      chains: ["op", "app"],
      feeds: { "ETH/USD": { decimals: 8, answer: 1n }, "BTC/USD": { decimals: 8, answer: 1n } },
      sequencer: { status: "up" }
    }),
    capture({
      name: "mainnet",
      chains: ["l1"],
      fork: { url: "https://rpc.example", blockNumber: 1n },
      samples: [],
      contracts: { USDT: { address: "0xdAC17F958D2ee523a2206206994597C13D831ec7", abi: erc20Abi } }
    })
  ]
})

declare const handle: DevnetHandle<typeof config>
declare const holder: `0x${string}`

export const accesses = [
  handle.op.canonical.multicall3.read.getChainId,
  handle.op.canonical.permit2.write.approve,
  handle.app.canonical.weth.write.deposit,
  handle.l1.tokens.USDC.read.balanceOf,
  handle.l1.tokens.fund(holder, { USDC: 1n, WBTC: 2n }),
  handle.op.feeds["ETH/USD"].read.latestRoundData,
  handle.app.feeds.setPrice("BTC/USD", 1n, { age: "1 hour" }),
  handle.app.feeds.setSequencer("down"),
  handle.l1.mainnet.USDT.read.totalSupply,
  handle.app.contracts.sequencer.read.latestAnswer
]
