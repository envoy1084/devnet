import { base, ethereum } from "devnet/effect/internal/chainConfig"
import { defineDevnet } from "devnet/effect/internal/declaration"
import { module } from "devnet/effect/internal/moduleTypes"
import type { DevnetHandle } from "devnet/effect/internal/surface"
import { erc20Abi, getContract, type PublicClient, type WalletClient } from "viem"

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

export type Clients = { readonly public: PublicClient; readonly wallet: WalletClient }
export const abis = [
  uniswapV3FactoryAbi,
  uniswapV3PoolAbi,
  nonfungiblePositionManagerAbi,
  swapRouter02Abi,
  quoterV2Abi,
  poolManagerAbi,
  positionManagerAbi,
  v4QuoterAbi,
  stateViewAbi,
  universalRouterAbi,
  safeAbi,
  safeProxyFactoryAbi,
  compatibilityFallbackHandlerAbi,
  multiSendAbi
] as const

declare const client: Clients
const address = "0x0000000000000000000000000000000000000001"
export const warmContract = getContract({ address, abi: erc20Abi, client }).read.balanceOf

const empty = module({ name: "empty", chains: ["l1", "app"], setup: async () => ({ ready: true }) })
const warm = defineDevnet({ chains: { l1: ethereum(), app: base({ chainId: 8453 }) }, modules: [empty] })
declare const devnet: DevnetHandle<typeof warm>
export const surfaces = [devnet.l1.client, devnet.app.client, devnet.app.empty.ready, devnet.app.contracts]
