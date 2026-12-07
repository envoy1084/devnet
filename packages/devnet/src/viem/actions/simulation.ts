/**
 * Simulation: run transactions against the chain without mining them.
 *
 * @stability unstable
 * @since 0.0.1
 */
import {
  type Address,
  type BlockTag,
  type Client,
  formatTransactionRequest,
  type Hash,
  type Hex,
  numberToHex,
  type RpcStateOverride,
  type TransactionRequest
} from "viem"

import { request } from "../internal/request.ts"

const blockId = (block: BlockTag | bigint | undefined): BlockTag | Hex | undefined =>
  typeof block === "bigint" ? numberToHex(block) : block

/**
 * The outcome of one call of `callMany`: its return data, or the reason it failed.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface CallManyResult {
  readonly value?: Hex | undefined
  readonly error?: string | undefined
}

/**
 * Runs bundles of calls in order, each seeing the state the previous calls left, and returns one result per call.
 *
 * **Details**
 *
 * `context` picks the starting state: a block and, optionally, how many of its transactions to apply first.
 * `stateOverride` is in RPC form (hex quantities).
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function callMany(client: Client, parameters: {
  readonly bundles: ReadonlyArray<{ readonly transactions: ReadonlyArray<TransactionRequest> }>
  readonly context?: { readonly block?: BlockTag | bigint | undefined; readonly transactionIndex?: number | undefined }
  readonly stateOverride?: RpcStateOverride | undefined
}): Promise<ReadonlyArray<ReadonlyArray<CallManyResult>>> {
  const bundles = parameters.bundles.map((bundle) => ({
    transactions: bundle.transactions.map((transaction) => formatTransactionRequest(transaction))
  }))
  const context = {
    blockNumber: blockId(parameters.context?.block) ?? "latest",
    ...(parameters.context?.transactionIndex === undefined
      ? {}
      : { transactionIndex: parameters.context.transactionIndex })
  }
  return request(client, "eth_callMany", [bundles, context, parameters.stateOverride ?? {}])
}

/**
 * The outcome of one transaction of `callBundle`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface CallBundleTransactionResult {
  readonly txHash: Hash
  readonly fromAddress: Address
  readonly toAddress: Address | null
  readonly gasUsed: bigint
  readonly gasPrice: bigint
  readonly gasFees: bigint
  readonly coinbaseDiff: bigint
  readonly ethSentToCoinbase: bigint
  readonly value?: Hex | undefined
  readonly revert?: string | undefined
  readonly error?: string | undefined
}

/**
 * The outcome of `callBundle`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface CallBundleResult {
  readonly bundleHash: Hash
  readonly bundleGasPrice: bigint
  readonly coinbaseDiff: bigint
  readonly ethSentToCoinbase: bigint
  readonly gasFees: bigint
  readonly totalGasUsed: bigint
  readonly stateBlockNumber: bigint
  readonly results: ReadonlyArray<CallBundleTransactionResult>
}

type Decimal = string | number

interface RpcCallBundleResult {
  readonly bundleHash: Hash
  readonly bundleGasPrice: Decimal
  readonly coinbaseDiff: Decimal
  readonly ethSentToCoinbase: Decimal
  readonly gasFees: Decimal
  readonly totalGasUsed: Decimal
  readonly stateBlockNumber: Decimal
  readonly results: ReadonlyArray<
    Omit<CallBundleTransactionResult, "gasUsed" | "gasPrice" | "gasFees" | "coinbaseDiff" | "ethSentToCoinbase"> & {
      readonly gasUsed: Decimal
      readonly gasPrice: Decimal
      readonly gasFees: Decimal
      readonly coinbaseDiff: Decimal
      readonly ethSentToCoinbase: Decimal
    }
  >
}

/**
 * Simulates signed transactions as a Flashbots-style bundle in block `blockNumber`, on the state of `stateBlock`
 * (`"latest"` by default).
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function callBundle(client: Client, parameters: {
  readonly transactions: ReadonlyArray<Hex>
  readonly blockNumber: bigint
  readonly stateBlock?: BlockTag | bigint | undefined
  readonly timestamp?: bigint | undefined
}): Promise<CallBundleResult> {
  const result = await request<RpcCallBundleResult>(client, "eth_callBundle", [{
    txs: parameters.transactions,
    blockNumber: numberToHex(parameters.blockNumber),
    stateBlockNumber: blockId(parameters.stateBlock) ?? "latest",
    ...(parameters.timestamp === undefined ? {} : { timestamp: Number(parameters.timestamp) })
  }])
  return {
    bundleHash: result.bundleHash,
    bundleGasPrice: BigInt(result.bundleGasPrice),
    coinbaseDiff: BigInt(result.coinbaseDiff),
    ethSentToCoinbase: BigInt(result.ethSentToCoinbase),
    gasFees: BigInt(result.gasFees),
    totalGasUsed: BigInt(result.totalGasUsed),
    stateBlockNumber: BigInt(result.stateBlockNumber),
    results: result.results.map((transaction) => ({
      ...transaction,
      gasUsed: BigInt(transaction.gasUsed),
      gasPrice: BigInt(transaction.gasPrice),
      gasFees: BigInt(transaction.gasFees),
      coinbaseDiff: BigInt(transaction.coinbaseDiff),
      ethSentToCoinbase: BigInt(transaction.ethSentToCoinbase)
    }))
  }
}
