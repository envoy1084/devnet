export * as warmUp from "./baseline.ts"

import { base, ethereum } from "devnet/effect/internal/chainConfig"
import type { Address } from "viem"

import { defineDevnet } from "devnet/effect/internal/declaration"
import { module } from "devnet/effect/internal/moduleTypes"
import type { DevnetHandle } from "devnet/effect/internal/surface"

import { tokens, vaultAbi } from "../../../typetest/fixtures/standIns.ts"

const vault = module({
  name: "vault",
  chains: ["app"],
  setup: async (ctx) => ({
    contracts: { vault: await ctx.deploy({ label: "vault", abi: vaultAbi, bytecode: "0x00" }) }
  }),
  expose: (_ctx, data) => ({ total: () => data.contracts.vault.read.totalAssets() })
})

export const config = defineDevnet({
  chains: { l1: ethereum(), app: base({ chainId: 8453 }) },
  modules: [tokens({ chains: ["l1", "app"], tokens: { USDC: { decimals: 6 } } }), vault]
})

declare const devnet: DevnetHandle<typeof config>
declare const holder: Address

export const forced = [
  devnet.l1.client.getBlockNumber,
  devnet.app.client.getBlockNumber,
  devnet.l1.contracts.USDC.read.balanceOf,
  devnet.app.contracts.vault.read.totalAssets,
  devnet.app.tokens.fund(holder, { USDC: 1n }),
  devnet.app.vault.total()
]
