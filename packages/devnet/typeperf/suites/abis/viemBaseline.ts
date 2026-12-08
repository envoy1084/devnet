export * as warmUp from "./baseline.ts"

import { type Account, type Chain, getContract, type PublicClient, type Transport, type WalletClient } from "viem"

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

// The clients devnet binds contracts to (`ContractRef.Clients`): the wallet signs with a dev account.
declare const client: { readonly public: PublicClient; readonly wallet: WalletClient<Transport, Chain, Account> }
const address = "0x0000000000000000000000000000000000000001"

const uniswapV3Factory = getContract({ address, abi: uniswapV3FactoryAbi, client })
const uniswapV3Pool = getContract({ address, abi: uniswapV3PoolAbi, client })
const nonfungiblePositionManager = getContract({ address, abi: nonfungiblePositionManagerAbi, client })
const swapRouter02 = getContract({ address, abi: swapRouter02Abi, client })
const quoterV2 = getContract({ address, abi: quoterV2Abi, client })
const poolManager = getContract({ address, abi: poolManagerAbi, client })
const positionManager = getContract({ address, abi: positionManagerAbi, client })
const v4Quoter = getContract({ address, abi: v4QuoterAbi, client })
const stateView = getContract({ address, abi: stateViewAbi, client })
const universalRouter = getContract({ address, abi: universalRouterAbi, client })
const safe = getContract({ address, abi: safeAbi, client })
const safeProxyFactory = getContract({ address, abi: safeProxyFactoryAbi, client })
const compatibilityFallbackHandler = getContract({ address, abi: compatibilityFallbackHandlerAbi, client })
const multiSend = getContract({ address, abi: multiSendAbi, client })

export const accesses = [
  uniswapV3Factory.read.feeAmountTickSpacing,
  uniswapV3Factory.write.createPool,
  uniswapV3Pool.read.factory,
  uniswapV3Pool.write.burn,
  nonfungiblePositionManager.read.DOMAIN_SEPARATOR,
  nonfungiblePositionManager.write.approve,
  swapRouter02.read.WETH9,
  swapRouter02.write.approveMax,
  quoterV2.read.WETH9,
  quoterV2.write.quoteExactInput,
  poolManager.read.allowance,
  poolManager.write.approve,
  positionManager.read.DOMAIN_SEPARATOR,
  positionManager.write.approve,
  v4Quoter.read.msgSender,
  v4Quoter.write._quoteExactInput,
  stateView.read.getFeeGrowthGlobals,
  universalRouter.read.SPOKE_POOL,
  universalRouter.write.execute,
  safe.read.VERSION,
  safe.write.addOwnerWithThreshold,
  safeProxyFactory.read.getChainId,
  safeProxyFactory.write.createChainSpecificProxyWithNonce,
  compatibilityFallbackHandler.read.encodeMessageDataForSafe,
  compatibilityFallbackHandler.write.simulate,
  multiSend.write.multiSend
]
