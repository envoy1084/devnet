export * as warmUp from "./baseline.ts"

import { base, celo, custom, ethereum, monad, opStack, tempo } from "devnet/effect/internal/chainConfig"
import type { Address } from "viem"

import { defineDevnet } from "devnet/effect/internal/declaration"
import { module } from "devnet/effect/internal/setupModule"
import type { DevnetHandle } from "devnet/effect/internal/surface"

import { aa, tokens } from "../../../typetest/fixtures/standIns.ts"
import { compatibilityFallbackHandlerAbi, multiSendAbi, safeAbi, safeProxyFactoryAbi } from "../../abis/safe.ts"
import {
  nonfungiblePositionManagerAbi,
  quoterV2Abi,
  swapRouter02Abi,
  uniswapV3FactoryAbi,
  uniswapV3PoolAbi
} from "../../abis/uniswapV3.ts"
import { poolManagerAbi, positionManagerAbi, stateViewAbi, v4QuoterAbi } from "../../abis/uniswapV4.ts"
import { universalRouterAbi } from "../../abis/universalRouter.ts"

const address = "0x0000000000000000000000000000000000000001"

const m0 = module({
  name: "m0",
  chains: ["c0", "c1", "c2", "c3"],
  dependsOn: [tokens.ref],
  setup: async (ctx) => ({
    contracts: {
      m0c0: await ctx.at({ label: "m0c0", abi: uniswapV3FactoryAbi, address }),
      m0c1: await ctx.at({ label: "m0c1", abi: uniswapV3PoolAbi, address }),
      m0c2: await ctx.at({ label: "m0c2", abi: nonfungiblePositionManagerAbi, address }),
      m0c3: await ctx.at({ label: "m0c3", abi: swapRouter02Abi, address }),
      m0c4: await ctx.at({ label: "m0c4", abi: quoterV2Abi, address })
    },
    index: 0
  }),
  expose: (_ctx, data) => ({ index: async () => data.index })
})

const m1 = module({
  name: "m1",
  chains: ["c1", "c2", "c3", "c4"],
  setup: async (ctx) => ({
    contracts: {
      m1c0: await ctx.at({ label: "m1c0", abi: poolManagerAbi, address }),
      m1c1: await ctx.at({ label: "m1c1", abi: positionManagerAbi, address }),
      m1c2: await ctx.at({ label: "m1c2", abi: v4QuoterAbi, address }),
      m1c3: await ctx.at({ label: "m1c3", abi: stateViewAbi, address }),
      m1c4: await ctx.at({ label: "m1c4", abi: universalRouterAbi, address })
    },
    index: 1
  }),
  expose: (_ctx, data) => ({ index: async () => data.index })
})

const m2 = module({
  name: "m2",
  chains: ["c2", "c3", "c4", "c5"],
  setup: async (ctx) => ({
    contracts: {
      m2c0: await ctx.at({ label: "m2c0", abi: safeAbi, address }),
      m2c1: await ctx.at({ label: "m2c1", abi: safeProxyFactoryAbi, address }),
      m2c2: await ctx.at({ label: "m2c2", abi: compatibilityFallbackHandlerAbi, address }),
      m2c3: await ctx.at({ label: "m2c3", abi: multiSendAbi, address }),
      m2c4: await ctx.at({ label: "m2c4", abi: uniswapV3FactoryAbi, address })
    },
    index: 2
  }),
  expose: (_ctx, data) => ({ index: async () => data.index })
})

const m3 = module({
  name: "m3",
  chains: ["c3", "c4", "c5", "c6"],
  setup: async (ctx) => ({
    contracts: {
      m3c0: await ctx.at({ label: "m3c0", abi: uniswapV3PoolAbi, address }),
      m3c1: await ctx.at({ label: "m3c1", abi: nonfungiblePositionManagerAbi, address }),
      m3c2: await ctx.at({ label: "m3c2", abi: swapRouter02Abi, address }),
      m3c3: await ctx.at({ label: "m3c3", abi: quoterV2Abi, address }),
      m3c4: await ctx.at({ label: "m3c4", abi: poolManagerAbi, address })
    },
    index: 3
  }),
  expose: (_ctx, data) => ({ index: async () => data.index })
})

const m4 = module({
  name: "m4",
  chains: ["c4", "c5", "c6", "c7"],
  setup: async (ctx) => ({
    contracts: {
      m4c0: await ctx.at({ label: "m4c0", abi: positionManagerAbi, address }),
      m4c1: await ctx.at({ label: "m4c1", abi: v4QuoterAbi, address }),
      m4c2: await ctx.at({ label: "m4c2", abi: stateViewAbi, address }),
      m4c3: await ctx.at({ label: "m4c3", abi: universalRouterAbi, address }),
      m4c4: await ctx.at({ label: "m4c4", abi: safeAbi, address })
    },
    index: 4
  }),
  expose: (_ctx, data) => ({ index: async () => data.index })
})

const m5 = module({
  name: "m5",
  chains: ["c5", "c6", "c7", "c8"],
  setup: async (ctx) => ({
    contracts: {
      m5c0: await ctx.at({ label: "m5c0", abi: safeProxyFactoryAbi, address }),
      m5c1: await ctx.at({ label: "m5c1", abi: compatibilityFallbackHandlerAbi, address }),
      m5c2: await ctx.at({ label: "m5c2", abi: multiSendAbi, address }),
      m5c3: await ctx.at({ label: "m5c3", abi: uniswapV3FactoryAbi, address }),
      m5c4: await ctx.at({ label: "m5c4", abi: uniswapV3PoolAbi, address })
    },
    index: 5
  }),
  expose: (_ctx, data) => ({ index: async () => data.index })
})

const m6 = module({
  name: "m6",
  chains: ["c6", "c7", "c8", "c9"],
  setup: async (ctx) => ({
    contracts: {
      m6c0: await ctx.at({ label: "m6c0", abi: nonfungiblePositionManagerAbi, address }),
      m6c1: await ctx.at({ label: "m6c1", abi: swapRouter02Abi, address }),
      m6c2: await ctx.at({ label: "m6c2", abi: quoterV2Abi, address }),
      m6c3: await ctx.at({ label: "m6c3", abi: poolManagerAbi, address }),
      m6c4: await ctx.at({ label: "m6c4", abi: positionManagerAbi, address })
    },
    index: 6
  }),
  expose: (_ctx, data) => ({ index: async () => data.index })
})

const m7 = module({
  name: "m7",
  chains: ["c7", "c8", "c9", "c10"],
  setup: async (ctx) => ({
    contracts: {
      m7c0: await ctx.at({ label: "m7c0", abi: v4QuoterAbi, address }),
      m7c1: await ctx.at({ label: "m7c1", abi: stateViewAbi, address }),
      m7c2: await ctx.at({ label: "m7c2", abi: universalRouterAbi, address }),
      m7c3: await ctx.at({ label: "m7c3", abi: safeAbi, address }),
      m7c4: await ctx.at({ label: "m7c4", abi: safeProxyFactoryAbi, address })
    },
    index: 7
  }),
  expose: (_ctx, data) => ({ index: async () => data.index })
})

const m8 = module({
  name: "m8",
  chains: ["c8", "c9", "c10", "c11"],
  setup: async (ctx) => ({
    contracts: {
      m8c0: await ctx.at({ label: "m8c0", abi: compatibilityFallbackHandlerAbi, address }),
      m8c1: await ctx.at({ label: "m8c1", abi: multiSendAbi, address }),
      m8c2: await ctx.at({ label: "m8c2", abi: uniswapV3FactoryAbi, address }),
      m8c3: await ctx.at({ label: "m8c3", abi: uniswapV3PoolAbi, address }),
      m8c4: await ctx.at({ label: "m8c4", abi: nonfungiblePositionManagerAbi, address })
    },
    index: 8
  }),
  expose: (_ctx, data) => ({ index: async () => data.index })
})

const m9 = module({
  name: "m9",
  chains: ["c9", "c10", "c11", "c0"],
  setup: async (ctx) => ({
    contracts: {
      m9c0: await ctx.at({ label: "m9c0", abi: swapRouter02Abi, address }),
      m9c1: await ctx.at({ label: "m9c1", abi: quoterV2Abi, address }),
      m9c2: await ctx.at({ label: "m9c2", abi: poolManagerAbi, address }),
      m9c3: await ctx.at({ label: "m9c3", abi: positionManagerAbi, address }),
      m9c4: await ctx.at({ label: "m9c4", abi: v4QuoterAbi, address })
    },
    index: 9
  }),
  expose: (_ctx, data) => ({ index: async () => data.index })
})

const m10 = module({
  name: "m10",
  chains: ["c10", "c11", "c0", "c1"],
  setup: async (ctx) => ({
    contracts: {
      m10c0: await ctx.at({ label: "m10c0", abi: stateViewAbi, address }),
      m10c1: await ctx.at({ label: "m10c1", abi: universalRouterAbi, address }),
      m10c2: await ctx.at({ label: "m10c2", abi: safeAbi, address }),
      m10c3: await ctx.at({ label: "m10c3", abi: safeProxyFactoryAbi, address }),
      m10c4: await ctx.at({ label: "m10c4", abi: compatibilityFallbackHandlerAbi, address })
    },
    index: 10
  }),
  expose: (_ctx, data) => ({ index: async () => data.index })
})

const m11 = module({
  name: "m11",
  chains: ["c11", "c0", "c1", "c2"],
  setup: async (ctx) => ({
    contracts: {
      m11c0: await ctx.at({ label: "m11c0", abi: multiSendAbi, address }),
      m11c1: await ctx.at({ label: "m11c1", abi: uniswapV3FactoryAbi, address }),
      m11c2: await ctx.at({ label: "m11c2", abi: uniswapV3PoolAbi, address }),
      m11c3: await ctx.at({ label: "m11c3", abi: nonfungiblePositionManagerAbi, address }),
      m11c4: await ctx.at({ label: "m11c4", abi: swapRouter02Abi, address })
    },
    index: 11
  }),
  expose: (_ctx, data) => ({ index: async () => data.index })
})

export const config = defineDevnet({
  chains: {
    c0: ethereum(),
    c1: base({ chainId: 8453 }),
    c2: opStack({ chainId: 901, parent: "c0" }),
    c3: tempo(),
    c4: monad(),
    c5: celo(),
    c6: custom({ chainId: 7001 }),
    c7: ethereum({ chainId: 7002 }),
    c8: base({ chainId: 7003 }),
    c9: opStack({ chainId: 7004, parent: "c7" }),
    c10: monad({ chainId: 7005 }),
    c11: custom({ chainId: 7006 })
  },
  modules: [
    tokens({ chains: ["c1", "c2", "c3"], tokens: { USDC: { decimals: 6 }, DAI: { decimals: 18 } } }),
    aa({ chains: ["c0", "c1", "c7", "c8"], entryPoints: ["0.7", "0.8"], accounts: ["kernel@3.3"] }),
    // @ts-expect-error m0 depends on tokens, which is not enabled on c0
    m0,
    m1,
    m2,
    m3,
    m4,
    m5,
    m6,
    m7,
    m8,
    m9,
    m10,
    m11
  ]
})

declare const devnet: DevnetHandle<typeof config>
declare const holder: Address

export const forced = [
  devnet.c0.client.getBlockNumber,
  devnet.c1.client.getBlockNumber,
  devnet.c2.client.getBlockNumber,
  devnet.c3.client.getBlockNumber,
  devnet.c4.client.getBlockNumber,
  devnet.c5.client.getBlockNumber,
  devnet.c6.client.getBlockNumber,
  devnet.c7.client.getBlockNumber,
  devnet.c8.client.getBlockNumber,
  devnet.c9.client.getBlockNumber,
  devnet.c10.client.getBlockNumber,
  devnet.c11.client.getBlockNumber,
  devnet.c0.contracts.m0c0.read.feeAmountTickSpacing,
  devnet.c0.contracts.m0c1.read.factory,
  devnet.c0.contracts.m0c2.read.DOMAIN_SEPARATOR,
  devnet.c0.contracts.m0c3.read.WETH9,
  devnet.c0.contracts.m0c4.read.WETH9,
  devnet.c0.m0.index(),
  devnet.c1.contracts.m0c0.read.feeAmountTickSpacing,
  devnet.c1.contracts.m0c1.read.factory,
  devnet.c1.contracts.m0c2.read.DOMAIN_SEPARATOR,
  devnet.c1.contracts.m0c3.read.WETH9,
  devnet.c1.contracts.m0c4.read.WETH9,
  devnet.c1.m0.index(),
  devnet.c2.contracts.m0c0.read.feeAmountTickSpacing,
  devnet.c2.contracts.m0c1.read.factory,
  devnet.c2.contracts.m0c2.read.DOMAIN_SEPARATOR,
  devnet.c2.contracts.m0c3.read.WETH9,
  devnet.c2.contracts.m0c4.read.WETH9,
  devnet.c2.m0.index(),
  devnet.c3.contracts.m0c0.read.feeAmountTickSpacing,
  devnet.c3.contracts.m0c1.read.factory,
  devnet.c3.contracts.m0c2.read.DOMAIN_SEPARATOR,
  devnet.c3.contracts.m0c3.read.WETH9,
  devnet.c3.contracts.m0c4.read.WETH9,
  devnet.c3.m0.index(),
  devnet.c1.contracts.m1c0.read.allowance,
  devnet.c1.contracts.m1c1.read.DOMAIN_SEPARATOR,
  devnet.c1.contracts.m1c2.read.msgSender,
  devnet.c1.contracts.m1c3.read.getFeeGrowthGlobals,
  devnet.c1.contracts.m1c4.read.SPOKE_POOL,
  devnet.c1.m1.index(),
  devnet.c2.contracts.m1c0.read.allowance,
  devnet.c2.contracts.m1c1.read.DOMAIN_SEPARATOR,
  devnet.c2.contracts.m1c2.read.msgSender,
  devnet.c2.contracts.m1c3.read.getFeeGrowthGlobals,
  devnet.c2.contracts.m1c4.read.SPOKE_POOL,
  devnet.c2.m1.index(),
  devnet.c3.contracts.m1c0.read.allowance,
  devnet.c3.contracts.m1c1.read.DOMAIN_SEPARATOR,
  devnet.c3.contracts.m1c2.read.msgSender,
  devnet.c3.contracts.m1c3.read.getFeeGrowthGlobals,
  devnet.c3.contracts.m1c4.read.SPOKE_POOL,
  devnet.c3.m1.index(),
  devnet.c4.contracts.m1c0.read.allowance,
  devnet.c4.contracts.m1c1.read.DOMAIN_SEPARATOR,
  devnet.c4.contracts.m1c2.read.msgSender,
  devnet.c4.contracts.m1c3.read.getFeeGrowthGlobals,
  devnet.c4.contracts.m1c4.read.SPOKE_POOL,
  devnet.c4.m1.index(),
  devnet.c2.contracts.m2c0.read.VERSION,
  devnet.c2.contracts.m2c1.read.getChainId,
  devnet.c2.contracts.m2c2.read.encodeMessageDataForSafe,
  devnet.c2.contracts.m2c3.write.multiSend,
  devnet.c2.contracts.m2c4.read.feeAmountTickSpacing,
  devnet.c2.m2.index(),
  devnet.c3.contracts.m2c0.read.VERSION,
  devnet.c3.contracts.m2c1.read.getChainId,
  devnet.c3.contracts.m2c2.read.encodeMessageDataForSafe,
  devnet.c3.contracts.m2c3.write.multiSend,
  devnet.c3.contracts.m2c4.read.feeAmountTickSpacing,
  devnet.c3.m2.index(),
  devnet.c4.contracts.m2c0.read.VERSION,
  devnet.c4.contracts.m2c1.read.getChainId,
  devnet.c4.contracts.m2c2.read.encodeMessageDataForSafe,
  devnet.c4.contracts.m2c3.write.multiSend,
  devnet.c4.contracts.m2c4.read.feeAmountTickSpacing,
  devnet.c4.m2.index(),
  devnet.c5.contracts.m2c0.read.VERSION,
  devnet.c5.contracts.m2c1.read.getChainId,
  devnet.c5.contracts.m2c2.read.encodeMessageDataForSafe,
  devnet.c5.contracts.m2c3.write.multiSend,
  devnet.c5.contracts.m2c4.read.feeAmountTickSpacing,
  devnet.c5.m2.index(),
  devnet.c3.contracts.m3c0.read.factory,
  devnet.c3.contracts.m3c1.read.DOMAIN_SEPARATOR,
  devnet.c3.contracts.m3c2.read.WETH9,
  devnet.c3.contracts.m3c3.read.WETH9,
  devnet.c3.contracts.m3c4.read.allowance,
  devnet.c3.m3.index(),
  devnet.c4.contracts.m3c0.read.factory,
  devnet.c4.contracts.m3c1.read.DOMAIN_SEPARATOR,
  devnet.c4.contracts.m3c2.read.WETH9,
  devnet.c4.contracts.m3c3.read.WETH9,
  devnet.c4.contracts.m3c4.read.allowance,
  devnet.c4.m3.index(),
  devnet.c5.contracts.m3c0.read.factory,
  devnet.c5.contracts.m3c1.read.DOMAIN_SEPARATOR,
  devnet.c5.contracts.m3c2.read.WETH9,
  devnet.c5.contracts.m3c3.read.WETH9,
  devnet.c5.contracts.m3c4.read.allowance,
  devnet.c5.m3.index(),
  devnet.c6.contracts.m3c0.read.factory,
  devnet.c6.contracts.m3c1.read.DOMAIN_SEPARATOR,
  devnet.c6.contracts.m3c2.read.WETH9,
  devnet.c6.contracts.m3c3.read.WETH9,
  devnet.c6.contracts.m3c4.read.allowance,
  devnet.c6.m3.index(),
  devnet.c4.contracts.m4c0.read.DOMAIN_SEPARATOR,
  devnet.c4.contracts.m4c1.read.msgSender,
  devnet.c4.contracts.m4c2.read.getFeeGrowthGlobals,
  devnet.c4.contracts.m4c3.read.SPOKE_POOL,
  devnet.c4.contracts.m4c4.read.VERSION,
  devnet.c4.m4.index(),
  devnet.c5.contracts.m4c0.read.DOMAIN_SEPARATOR,
  devnet.c5.contracts.m4c1.read.msgSender,
  devnet.c5.contracts.m4c2.read.getFeeGrowthGlobals,
  devnet.c5.contracts.m4c3.read.SPOKE_POOL,
  devnet.c5.contracts.m4c4.read.VERSION,
  devnet.c5.m4.index(),
  devnet.c6.contracts.m4c0.read.DOMAIN_SEPARATOR,
  devnet.c6.contracts.m4c1.read.msgSender,
  devnet.c6.contracts.m4c2.read.getFeeGrowthGlobals,
  devnet.c6.contracts.m4c3.read.SPOKE_POOL,
  devnet.c6.contracts.m4c4.read.VERSION,
  devnet.c6.m4.index(),
  devnet.c7.contracts.m4c0.read.DOMAIN_SEPARATOR,
  devnet.c7.contracts.m4c1.read.msgSender,
  devnet.c7.contracts.m4c2.read.getFeeGrowthGlobals,
  devnet.c7.contracts.m4c3.read.SPOKE_POOL,
  devnet.c7.contracts.m4c4.read.VERSION,
  devnet.c7.m4.index(),
  devnet.c5.contracts.m5c0.read.getChainId,
  devnet.c5.contracts.m5c1.read.encodeMessageDataForSafe,
  devnet.c5.contracts.m5c2.write.multiSend,
  devnet.c5.contracts.m5c3.read.feeAmountTickSpacing,
  devnet.c5.contracts.m5c4.read.factory,
  devnet.c5.m5.index(),
  devnet.c6.contracts.m5c0.read.getChainId,
  devnet.c6.contracts.m5c1.read.encodeMessageDataForSafe,
  devnet.c6.contracts.m5c2.write.multiSend,
  devnet.c6.contracts.m5c3.read.feeAmountTickSpacing,
  devnet.c6.contracts.m5c4.read.factory,
  devnet.c6.m5.index(),
  devnet.c7.contracts.m5c0.read.getChainId,
  devnet.c7.contracts.m5c1.read.encodeMessageDataForSafe,
  devnet.c7.contracts.m5c2.write.multiSend,
  devnet.c7.contracts.m5c3.read.feeAmountTickSpacing,
  devnet.c7.contracts.m5c4.read.factory,
  devnet.c7.m5.index(),
  devnet.c8.contracts.m5c0.read.getChainId,
  devnet.c8.contracts.m5c1.read.encodeMessageDataForSafe,
  devnet.c8.contracts.m5c2.write.multiSend,
  devnet.c8.contracts.m5c3.read.feeAmountTickSpacing,
  devnet.c8.contracts.m5c4.read.factory,
  devnet.c8.m5.index(),
  devnet.c6.contracts.m6c0.read.DOMAIN_SEPARATOR,
  devnet.c6.contracts.m6c1.read.WETH9,
  devnet.c6.contracts.m6c2.read.WETH9,
  devnet.c6.contracts.m6c3.read.allowance,
  devnet.c6.contracts.m6c4.read.DOMAIN_SEPARATOR,
  devnet.c6.m6.index(),
  devnet.c7.contracts.m6c0.read.DOMAIN_SEPARATOR,
  devnet.c7.contracts.m6c1.read.WETH9,
  devnet.c7.contracts.m6c2.read.WETH9,
  devnet.c7.contracts.m6c3.read.allowance,
  devnet.c7.contracts.m6c4.read.DOMAIN_SEPARATOR,
  devnet.c7.m6.index(),
  devnet.c8.contracts.m6c0.read.DOMAIN_SEPARATOR,
  devnet.c8.contracts.m6c1.read.WETH9,
  devnet.c8.contracts.m6c2.read.WETH9,
  devnet.c8.contracts.m6c3.read.allowance,
  devnet.c8.contracts.m6c4.read.DOMAIN_SEPARATOR,
  devnet.c8.m6.index(),
  devnet.c9.contracts.m6c0.read.DOMAIN_SEPARATOR,
  devnet.c9.contracts.m6c1.read.WETH9,
  devnet.c9.contracts.m6c2.read.WETH9,
  devnet.c9.contracts.m6c3.read.allowance,
  devnet.c9.contracts.m6c4.read.DOMAIN_SEPARATOR,
  devnet.c9.m6.index(),
  devnet.c7.contracts.m7c0.read.msgSender,
  devnet.c7.contracts.m7c1.read.getFeeGrowthGlobals,
  devnet.c7.contracts.m7c2.read.SPOKE_POOL,
  devnet.c7.contracts.m7c3.read.VERSION,
  devnet.c7.contracts.m7c4.read.getChainId,
  devnet.c7.m7.index(),
  devnet.c8.contracts.m7c0.read.msgSender,
  devnet.c8.contracts.m7c1.read.getFeeGrowthGlobals,
  devnet.c8.contracts.m7c2.read.SPOKE_POOL,
  devnet.c8.contracts.m7c3.read.VERSION,
  devnet.c8.contracts.m7c4.read.getChainId,
  devnet.c8.m7.index(),
  devnet.c9.contracts.m7c0.read.msgSender,
  devnet.c9.contracts.m7c1.read.getFeeGrowthGlobals,
  devnet.c9.contracts.m7c2.read.SPOKE_POOL,
  devnet.c9.contracts.m7c3.read.VERSION,
  devnet.c9.contracts.m7c4.read.getChainId,
  devnet.c9.m7.index(),
  devnet.c10.contracts.m7c0.read.msgSender,
  devnet.c10.contracts.m7c1.read.getFeeGrowthGlobals,
  devnet.c10.contracts.m7c2.read.SPOKE_POOL,
  devnet.c10.contracts.m7c3.read.VERSION,
  devnet.c10.contracts.m7c4.read.getChainId,
  devnet.c10.m7.index(),
  devnet.c8.contracts.m8c0.read.encodeMessageDataForSafe,
  devnet.c8.contracts.m8c1.write.multiSend,
  devnet.c8.contracts.m8c2.read.feeAmountTickSpacing,
  devnet.c8.contracts.m8c3.read.factory,
  devnet.c8.contracts.m8c4.read.DOMAIN_SEPARATOR,
  devnet.c8.m8.index(),
  devnet.c9.contracts.m8c0.read.encodeMessageDataForSafe,
  devnet.c9.contracts.m8c1.write.multiSend,
  devnet.c9.contracts.m8c2.read.feeAmountTickSpacing,
  devnet.c9.contracts.m8c3.read.factory,
  devnet.c9.contracts.m8c4.read.DOMAIN_SEPARATOR,
  devnet.c9.m8.index(),
  devnet.c10.contracts.m8c0.read.encodeMessageDataForSafe,
  devnet.c10.contracts.m8c1.write.multiSend,
  devnet.c10.contracts.m8c2.read.feeAmountTickSpacing,
  devnet.c10.contracts.m8c3.read.factory,
  devnet.c10.contracts.m8c4.read.DOMAIN_SEPARATOR,
  devnet.c10.m8.index(),
  devnet.c11.contracts.m8c0.read.encodeMessageDataForSafe,
  devnet.c11.contracts.m8c1.write.multiSend,
  devnet.c11.contracts.m8c2.read.feeAmountTickSpacing,
  devnet.c11.contracts.m8c3.read.factory,
  devnet.c11.contracts.m8c4.read.DOMAIN_SEPARATOR,
  devnet.c11.m8.index(),
  devnet.c9.contracts.m9c0.read.WETH9,
  devnet.c9.contracts.m9c1.read.WETH9,
  devnet.c9.contracts.m9c2.read.allowance,
  devnet.c9.contracts.m9c3.read.DOMAIN_SEPARATOR,
  devnet.c9.contracts.m9c4.read.msgSender,
  devnet.c9.m9.index(),
  devnet.c10.contracts.m9c0.read.WETH9,
  devnet.c10.contracts.m9c1.read.WETH9,
  devnet.c10.contracts.m9c2.read.allowance,
  devnet.c10.contracts.m9c3.read.DOMAIN_SEPARATOR,
  devnet.c10.contracts.m9c4.read.msgSender,
  devnet.c10.m9.index(),
  devnet.c11.contracts.m9c0.read.WETH9,
  devnet.c11.contracts.m9c1.read.WETH9,
  devnet.c11.contracts.m9c2.read.allowance,
  devnet.c11.contracts.m9c3.read.DOMAIN_SEPARATOR,
  devnet.c11.contracts.m9c4.read.msgSender,
  devnet.c11.m9.index(),
  devnet.c0.contracts.m9c0.read.WETH9,
  devnet.c0.contracts.m9c1.read.WETH9,
  devnet.c0.contracts.m9c2.read.allowance,
  devnet.c0.contracts.m9c3.read.DOMAIN_SEPARATOR,
  devnet.c0.contracts.m9c4.read.msgSender,
  devnet.c0.m9.index(),
  devnet.c10.contracts.m10c0.read.getFeeGrowthGlobals,
  devnet.c10.contracts.m10c1.read.SPOKE_POOL,
  devnet.c10.contracts.m10c2.read.VERSION,
  devnet.c10.contracts.m10c3.read.getChainId,
  devnet.c10.contracts.m10c4.read.encodeMessageDataForSafe,
  devnet.c10.m10.index(),
  devnet.c11.contracts.m10c0.read.getFeeGrowthGlobals,
  devnet.c11.contracts.m10c1.read.SPOKE_POOL,
  devnet.c11.contracts.m10c2.read.VERSION,
  devnet.c11.contracts.m10c3.read.getChainId,
  devnet.c11.contracts.m10c4.read.encodeMessageDataForSafe,
  devnet.c11.m10.index(),
  devnet.c0.contracts.m10c0.read.getFeeGrowthGlobals,
  devnet.c0.contracts.m10c1.read.SPOKE_POOL,
  devnet.c0.contracts.m10c2.read.VERSION,
  devnet.c0.contracts.m10c3.read.getChainId,
  devnet.c0.contracts.m10c4.read.encodeMessageDataForSafe,
  devnet.c0.m10.index(),
  devnet.c1.contracts.m10c0.read.getFeeGrowthGlobals,
  devnet.c1.contracts.m10c1.read.SPOKE_POOL,
  devnet.c1.contracts.m10c2.read.VERSION,
  devnet.c1.contracts.m10c3.read.getChainId,
  devnet.c1.contracts.m10c4.read.encodeMessageDataForSafe,
  devnet.c1.m10.index(),
  devnet.c11.contracts.m11c0.write.multiSend,
  devnet.c11.contracts.m11c1.read.feeAmountTickSpacing,
  devnet.c11.contracts.m11c2.read.factory,
  devnet.c11.contracts.m11c3.read.DOMAIN_SEPARATOR,
  devnet.c11.contracts.m11c4.read.WETH9,
  devnet.c11.m11.index(),
  devnet.c0.contracts.m11c0.write.multiSend,
  devnet.c0.contracts.m11c1.read.feeAmountTickSpacing,
  devnet.c0.contracts.m11c2.read.factory,
  devnet.c0.contracts.m11c3.read.DOMAIN_SEPARATOR,
  devnet.c0.contracts.m11c4.read.WETH9,
  devnet.c0.m11.index(),
  devnet.c1.contracts.m11c0.write.multiSend,
  devnet.c1.contracts.m11c1.read.feeAmountTickSpacing,
  devnet.c1.contracts.m11c2.read.factory,
  devnet.c1.contracts.m11c3.read.DOMAIN_SEPARATOR,
  devnet.c1.contracts.m11c4.read.WETH9,
  devnet.c1.m11.index(),
  devnet.c2.contracts.m11c0.write.multiSend,
  devnet.c2.contracts.m11c1.read.feeAmountTickSpacing,
  devnet.c2.contracts.m11c2.read.factory,
  devnet.c2.contracts.m11c3.read.DOMAIN_SEPARATOR,
  devnet.c2.contracts.m11c4.read.WETH9,
  devnet.c2.m11.index(),
  devnet.c0.aa.bundler.flush(),
  devnet.c1.aa.bundler.flush(),
  devnet.c7.aa.bundler.flush(),
  devnet.c8.aa.bundler.flush(),
  devnet.c1.tokens.fund(holder, { USDC: 1n })
]
