export * as warmUp from "./baseline.ts"

import { base, ethereum, opStack, tempo } from "devnet/effect/internal/chainConfig"
import * as Effect from "effect/Effect"
import type { Account, Address } from "viem"

import { chain, defineDevnet, module as moduleService } from "devnet/effect/internal/declaration"
import { module } from "devnet/effect/internal/moduleTypes"

import { aa, canonical, feeds, tokens, vaultAbi } from "../../../typetest/fixtures/standIns.ts"

const app = module({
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

const keeper = module({
  name: "keeper",
  chains: ["app"],
  dependsOn: [app],
  setup: async (ctx) => ({ vault: ctx.modules.app.contracts.vault.address, interval: 60 }),
  expose: (ctx) => ({ poke: (from: Account) => ctx.modules.app.deposit(from, 0n) })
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
    feeds({ chains: ["app"], feeds: { "ETH/USD": { decimals: 8 }, "BTC/USD": { decimals: 8 } } }),
    aa({ chains: ["app"], entryPoints: ["0.7", "0.8"], accounts: ["simple7702", "kernel@3.3"], bundler: "dev" }),
    app,
    keeper
  ]
})

declare const holder: Address
declare const owner: Account

export const program = Effect.gen(function*() {
  const l1 = yield* chain(config, "l1")
  const app = yield* chain(config, "app")
  const vault = yield* moduleService(config, "app", "app")
  yield* app.tokens.fund(holder, { USDC: 1n })
  yield* app.feeds.setPrice("ETH/USD", 1n)
  yield* app.app.deposit(owner, 1n)
  yield* app.keeper.poke(owner)
  yield* app.aa.bundler.flush
  yield* vault.deposit(owner, 1n)
  return [
    l1.client.getBlockNumber,
    l1.contracts.multicall3.read.getBlockNumber,
    l1.contracts.permit2.read.allowance,
    l1.contracts.weth.read.balanceOf,
    l1.contracts.USDC.read.balanceOf,
    app.contracts.DAI.read.balanceOf,
    app.contracts["ETH/USD"].read.latestRoundData,
    app.contracts.vault.read.totalAssets,
    app.aa.entryPoints["0.7"].read.getNonce,
    vault.fee
  ] as const
})
