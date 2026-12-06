import { base, celo, custom, ethereum, monad, opStack, tempo } from "devnet/effect/internal/chainConfig"
import { chain, defineDevnet, make } from "devnet/effect/internal/declaration"
import { module } from "devnet/effect/internal/moduleTypes"
import type { DevnetHandle } from "devnet/effect/internal/surface"
import * as Effect from "effect/Effect"

import { aa, canonical, feeds, tokens, vaultAbi } from "../../../typetest/fixtures/standIns.ts"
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

export const warmUp = [base, celo, custom, ethereum, monad, opStack, tempo, defineDevnet, make, module]
export const standIns = [aa, canonical, feeds, tokens, vaultAbi]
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
]

const warm = defineDevnet({
  chains: { l1: ethereum(), app: base({ chainId: 8453 }), op: opStack({ chainId: 901, parent: "l1" }), t: tempo() }
})
declare const devnet: DevnetHandle<typeof warm>
export const clients = [devnet.l1.client, devnet.app.client, devnet.op.client, devnet.t.client]
export const program = Effect.gen(function*() {
  const l1 = yield* chain(warm, "l1")
  return l1.chainId
})
