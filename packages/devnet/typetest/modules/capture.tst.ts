import { describe, expect, it } from "tstyche"
import { erc20Abi } from "viem"

import { defineDevnet, ethereum } from "devnet"
import type { DevnetHandle } from "devnet/effect/internal/surface"
import { capture } from "devnet/modules/capture"

const usdc = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
const Local = defineDevnet({
  chains: { l1: ethereum(), app: ethereum() },
  modules: [
    capture({
      name: "mainnet",
      chains: ["l1"],
      fork: { url: "https://rpc.example", blockNumber: 1n },
      samples: [],
      contracts: { USDC: { address: usdc, abi: erc20Abi } }
    })
  ]
})
type Handle = DevnetHandle<typeof Local>
declare const devnet: Handle

describe("capture", () => {
  it("types the captured contracts under the capture's name", () => {
    expect(devnet.l1.mainnet.USDC.read.totalSupply()).type.toBe<Promise<bigint>>()
    expect(devnet.l1.mainnet.source.blockNumber).type.toBe<bigint>()
    expect<keyof Handle["l1"]["contracts"]>().type.toBe<"USDC">()
    expect<Handle["app"]>().type.not.toHaveProperty("mainnet")
  })
})
