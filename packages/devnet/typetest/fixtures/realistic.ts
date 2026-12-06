import type { Account } from "viem"

import { base, ethereum, opStack, tempo } from "devnet/effect/internal/chainConfig"
import { defineDevnet } from "devnet/effect/internal/declaration"
import { module } from "devnet/effect/internal/moduleTypes"
import { aa, canonical, tokens, vaultAbi } from "./standIns.ts"

export const app = module({
  name: "app",
  chains: ["app"],
  dependsOn: [tokens.ref],
  setup: async (ctx) => ({
    contracts: { vault: await ctx.deploy({ label: "vault", abi: vaultAbi, bytecode: "0x00" }) },
    fee: 30n,
    usdc: ctx.modules.tokens.USDC.address
  }),
  expose: (_ctx, data) => ({
    deposit: (from: Account, amount: bigint) =>
      data.contracts.vault.write.deposit([amount], { account: from, chain: null })
  })
})

export const config = defineDevnet({
  chains: {
    l1: ethereum(),
    app: base({ chainId: 8453 }),
    op: opStack({ chainId: 901, parent: "l1" }),
    t: tempo()
  },
  modules: [
    canonical({ chains: ["l1", "app"] }),
    tokens({ chains: ["l1", "app"], tokens: { USDC: { decimals: 6 }, DAI: { decimals: 18 } } }),
    aa({ chains: ["app"], entryPoints: ["0.7", "0.8"], accounts: ["simple7702", "kernel@3.3"], bundler: "dev" }),
    app
  ]
})
