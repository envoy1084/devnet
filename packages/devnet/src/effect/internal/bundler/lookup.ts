/**
 * Receipts and lookups, read from the chain on every request: the EntryPoints' logs and the bundle transactions.
 * Nothing is cached, so after a revert there is nothing stale to report.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import {
  type Address,
  type Client,
  decodeFunctionData,
  encodeEventTopics,
  getAddress,
  type Hex,
  hexToBigInt,
  numberToHex,
  slice,
  toHex
} from "viem"
import { entryPoint07Abi, type RpcUserOperation } from "viem/account-abstraction"

import { encode, type Operation } from "./codec.ts"
import type { EntryPoint } from "./entryPoints.ts"
import type { BundlerRpcError } from "./errors.ts"
import { request } from "./node.ts"

interface RpcLog {
  readonly address: Address
  readonly topics: ReadonlyArray<Hex>
  readonly data: Hex
  readonly logIndex: Hex
  readonly transactionHash: Hex
  readonly blockNumber: Hex
  readonly blockHash: Hex
}

// The event signatures are the same on every EntryPoint version.
const userOperationEventTopic = encodeEventTopics({ abi: entryPoint07Abi, eventName: "UserOperationEvent" })[0]!
const beforeExecutionTopic = encodeEventTopics({ abi: entryPoint07Abi, eventName: "BeforeExecution" })[0]!
const revertReasonTopic = encodeEventTopics({ abi: entryPoint07Abi, eventName: "UserOperationRevertReason" })[0]!

/**
 * The block to scan logs from: 0 on a local chain, the block after the fork on a fork (never the upstream's range).
 *
 * @internal
 */
export const scanStart = (client: Client): Effect.Effect<Hex, BundlerRpcError> =>
  Effect.map(
    request<{ readonly forkedNetwork?: { readonly forkBlockNumber: number } | null }>(client, "anvil_metadata"),
    (metadata) =>
      metadata.forkedNetwork === undefined || metadata.forkedNetwork === null
        ? "0x0"
        : numberToHex(metadata.forkedNetwork.forkBlockNumber + 1)
  )

const eventOf = Effect.fnUntraced(function*(client: Client, entryPoints: ReadonlyArray<EntryPoint>, hash: Hex) {
  const logs = yield* request<ReadonlyArray<RpcLog>>(client, "eth_getLogs", [
    {
      address: entryPoints.map((entryPoint) => entryPoint.address),
      topics: [userOperationEventTopic, hash],
      fromBlock: yield* scanStart(client),
      toBlock: "latest"
    }
  ])
  return logs[0]
})

const word = (data: Hex, index: number) => hexToBigInt(slice(data, index * 32, index * 32 + 32))

/**
 * The receipt of a user operation in ERC-4337's RPC shape, or `null` when no bundle has included it.
 *
 * @internal
 */
export const receipt = (
  client: Client,
  entryPoints: ReadonlyArray<EntryPoint>,
  hash: Hex
): Effect.Effect<unknown, BundlerRpcError> =>
  Effect.gen(function*() {
    const event = yield* eventOf(client, entryPoints, hash)
    if (event === undefined) return null
    const transaction = yield* request<{ readonly logs: ReadonlyArray<RpcLog> } & Record<string, unknown>>(
      client,
      "eth_getTransactionReceipt",
      [event.transactionHash]
    )
    const index = BigInt(event.logIndex)
    // This op's logs: after the previous op's event (or BeforeExecution) in the same transaction, before its own.
    const boundary = transaction.logs
      .filter((log) =>
        BigInt(log.logIndex) < index &&
        getAddress(log.address) === getAddress(event.address) &&
        (log.topics[0] === userOperationEventTopic || log.topics[0] === beforeExecutionTopic)
      )
      .reduce((latest, log) => (BigInt(log.logIndex) > latest ? BigInt(log.logIndex) : latest), BigInt(-1))
    const logs = transaction.logs.filter((log) => BigInt(log.logIndex) > boundary && BigInt(log.logIndex) < index)
    const revert = transaction.logs.find((log) => log.topics[0] === revertReasonTopic && log.topics[1] === hash)
    const paymaster = `0x${event.topics[3]!.slice(26)}` as Address
    return {
      userOpHash: hash,
      entryPoint: getAddress(event.address),
      sender: getAddress(`0x${event.topics[2]!.slice(26)}`),
      nonce: toHex(word(event.data, 0)),
      paymaster: getAddress(paymaster),
      success: word(event.data, 1) === BigInt(1),
      actualGasCost: toHex(word(event.data, 2)),
      actualGasUsed: toHex(word(event.data, 3)),
      ...(revert === undefined ? {} : { reason: revertReasonOf(revert.data) }),
      logs: logs.filter((log) => log.topics[0] !== revertReasonTopic),
      receipt: transaction
    }
  })

// UserOperationRevertReason's data: nonce, then the revert bytes (offset, length, bytes).
const revertReasonOf = (data: Hex): Hex => {
  const length = Number(word(data, 2))
  return slice(data, 96, 96 + length) as Hex
}

const mask128 = (BigInt(1) << BigInt(128)) - BigInt(1)

/**
 * The RPC form of a packed (v0.7+) user operation from a bundle's calldata.
 *
 * @internal
 */
export const unpack = (packed: {
  readonly sender: Address
  readonly nonce: bigint
  readonly initCode: Hex
  readonly callData: Hex
  readonly accountGasLimits: Hex
  readonly preVerificationGas: bigint
  readonly gasFees: Hex
  readonly paymasterAndData: Hex
  readonly signature: Hex
}): RpcUserOperation => {
  const limits = BigInt(packed.accountGasLimits)
  const fees = BigInt(packed.gasFees)
  const op: Record<string, unknown> = {
    sender: packed.sender,
    nonce: toHex(packed.nonce),
    callData: packed.callData,
    verificationGasLimit: toHex(limits >> BigInt(128)),
    callGasLimit: toHex(limits & mask128),
    preVerificationGas: toHex(packed.preVerificationGas),
    maxPriorityFeePerGas: toHex(fees >> BigInt(128)),
    maxFeePerGas: toHex(fees & mask128),
    signature: packed.signature
  }
  if (packed.initCode.length > 2) {
    op.factory = slice(packed.initCode, 0, 20)
    op.factoryData = slice(packed.initCode, 20)
  }
  if (packed.paymasterAndData.length > 2) {
    op.paymaster = slice(packed.paymasterAndData, 0, 20)
    op.paymasterVerificationGasLimit = toHex(hexToBigInt(slice(packed.paymasterAndData, 20, 36)))
    op.paymasterPostOpGasLimit = toHex(hexToBigInt(slice(packed.paymasterAndData, 36, 52)))
    op.paymasterData = slice(packed.paymasterAndData, 52)
  }
  return op as unknown as RpcUserOperation
}

/**
 * A user operation by hash: from the mempool (not yet in a block), else from the bundle that included it, else
 * `null`.
 *
 * @internal
 */
export const byHash = (
  client: Client,
  entryPoints: ReadonlyArray<EntryPoint>,
  hash: Hex,
  queued: { readonly op: Operation; readonly entryPoint: EntryPoint } | undefined
): Effect.Effect<unknown, BundlerRpcError> =>
  Effect.gen(function*() {
    if (queued !== undefined) {
      return {
        userOperation: encode(queued.op),
        entryPoint: queued.entryPoint.address,
        blockNumber: null,
        blockHash: null,
        transactionHash: null
      }
    }
    const event = yield* eventOf(client, entryPoints, hash)
    if (event === undefined) return null
    const entryPoint = entryPoints.find((candidate) => getAddress(candidate.address) === getAddress(event.address))!
    const transaction = yield* request<
      { readonly input: Hex; readonly hash: Hex; readonly blockHash: Hex; readonly blockNumber: Hex }
    >(
      client,
      "eth_getTransactionByHash",
      [event.transactionHash]
    )
    const { args, functionName } = decodeFunctionData({ abi: entryPoint.abi, data: transaction.input }) as unknown as {
      readonly functionName: string
      readonly args: readonly [ReadonlyArray<Record<string, unknown>>, Address]
    }
    // handleAggregatedOps takes groups of ops, one per aggregator.
    const ops = functionName === "handleAggregatedOps"
      ? args[0].flatMap((group) => group["userOps"] as ReadonlyArray<Record<string, unknown>>)
      : args[0]
    const sender = getAddress(`0x${event.topics[2]!.slice(26)}`)
    const nonce = word(event.data, 0)
    const included = ops.find((op) => getAddress(op.sender as Address) === sender && op.nonce === nonce)
    if (included === undefined) return null
    const userOperation = entryPoint.version === "0.6"
      ? encode(included as unknown as Operation)
      : unpack(included as never)
    return {
      userOperation,
      entryPoint: entryPoint.address,
      transactionHash: transaction.hash,
      blockHash: transaction.blockHash,
      blockNumber: transaction.blockNumber
    }
  })
