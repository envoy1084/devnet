export * as warmUp from "./baseline.ts"

import { base, ethereum } from "devnet/effect/internal/chainConfig"
import { defineDevnet } from "devnet/effect/internal/declaration"
import { module } from "devnet/effect/internal/setupModule"
import type { DevnetHandle } from "devnet/effect/internal/surface"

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

const group0 = module({
  name: "group0",
  chains: ["l1", "app"],
  setup: async (ctx) => ({
    contracts: {
      uniswapV3Factory: await ctx.at({ label: "uniswapV3Factory", abi: uniswapV3FactoryAbi, address }),
      uniswapV3Pool: await ctx.at({ label: "uniswapV3Pool", abi: uniswapV3PoolAbi, address }),
      nonfungiblePositionManager: await ctx.at({
        label: "nonfungiblePositionManager",
        abi: nonfungiblePositionManagerAbi,
        address
      }),
      swapRouter02: await ctx.at({ label: "swapRouter02", abi: swapRouter02Abi, address })
    }
  })
})

const group1 = module({
  name: "group1",
  chains: ["l1", "app"],
  setup: async (ctx) => ({
    contracts: {
      quoterV2: await ctx.at({ label: "quoterV2", abi: quoterV2Abi, address }),
      poolManager: await ctx.at({ label: "poolManager", abi: poolManagerAbi, address }),
      positionManager: await ctx.at({ label: "positionManager", abi: positionManagerAbi, address }),
      v4Quoter: await ctx.at({ label: "v4Quoter", abi: v4QuoterAbi, address })
    }
  })
})

const group2 = module({
  name: "group2",
  chains: ["l1", "app"],
  setup: async (ctx) => ({
    contracts: {
      stateView: await ctx.at({ label: "stateView", abi: stateViewAbi, address }),
      universalRouter: await ctx.at({ label: "universalRouter", abi: universalRouterAbi, address }),
      safe: await ctx.at({ label: "safe", abi: safeAbi, address })
    }
  })
})

const group3 = module({
  name: "group3",
  chains: ["l1", "app"],
  setup: async (ctx) => ({
    contracts: {
      safeProxyFactory: await ctx.at({ label: "safeProxyFactory", abi: safeProxyFactoryAbi, address }),
      compatibilityFallbackHandler: await ctx.at({
        label: "compatibilityFallbackHandler",
        abi: compatibilityFallbackHandlerAbi,
        address
      }),
      multiSend: await ctx.at({ label: "multiSend", abi: multiSendAbi, address })
    }
  })
})

export const config = defineDevnet({
  chains: { l1: ethereum(), app: base({ chainId: 8453 }) },
  modules: [group0, group1, group2, group3]
})

declare const devnet: DevnetHandle<typeof config>

export const accesses = [
  devnet.app.contracts.uniswapV3Factory.read.feeAmountTickSpacing,
  devnet.app.contracts.uniswapV3Factory.write.createPool,
  devnet.app.contracts.uniswapV3Pool.read.factory,
  devnet.app.contracts.uniswapV3Pool.write.burn,
  devnet.app.contracts.nonfungiblePositionManager.read.DOMAIN_SEPARATOR,
  devnet.app.contracts.nonfungiblePositionManager.write.approve,
  devnet.app.contracts.swapRouter02.read.WETH9,
  devnet.app.contracts.swapRouter02.write.approveMax,
  devnet.app.contracts.quoterV2.read.WETH9,
  devnet.app.contracts.quoterV2.write.quoteExactInput,
  devnet.app.contracts.poolManager.read.allowance,
  devnet.app.contracts.poolManager.write.approve,
  devnet.app.contracts.positionManager.read.DOMAIN_SEPARATOR,
  devnet.app.contracts.positionManager.write.approve,
  devnet.app.contracts.v4Quoter.read.msgSender,
  devnet.app.contracts.v4Quoter.write._quoteExactInput,
  devnet.app.contracts.stateView.read.getFeeGrowthGlobals,
  devnet.app.contracts.universalRouter.read.SPOKE_POOL,
  devnet.app.contracts.universalRouter.write.execute,
  devnet.app.contracts.safe.read.VERSION,
  devnet.app.contracts.safe.write.addOwnerWithThreshold,
  devnet.app.contracts.safeProxyFactory.read.getChainId,
  devnet.app.contracts.safeProxyFactory.write.createChainSpecificProxyWithNonce,
  devnet.app.contracts.compatibilityFallbackHandler.read.encodeMessageDataForSafe,
  devnet.app.contracts.compatibilityFallbackHandler.write.simulate,
  devnet.app.contracts.multiSend.write.multiSend
]
