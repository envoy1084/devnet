/**
 * Introspection: what the node is and what it holds.
 *
 * @stability unstable
 * @since 0.0.1
 */
import { type Client, type Hash, type Hex, hexToBigInt } from "viem"

import { request } from "../internal/request.ts"

/**
 * The node's configuration and head, from `anvil_nodeInfo`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AnvilNodeInfo {
  readonly currentBlockNumber: bigint
  readonly currentBlockTimestamp: bigint
  readonly currentBlockHash: Hash
  /** The active hardfork, as anvil names it (`"Bpo1"`, `"T13"`, …). */
  readonly hardFork: string
  readonly transactionOrder: string
  readonly environment: {
    readonly baseFee: bigint
    readonly chainId: number
    /** The configured block gas limit. */
    readonly gasLimit: bigint
    readonly gasPrice: bigint
  }
  readonly forkConfig: {
    /** The fork URL as given to anvil, secrets included. */
    readonly forkUrl: string | null
    readonly forkBlockNumber: bigint | null
    readonly forkRetryBackoff: number | null
  }
  /** `"ethereum"`, `"optimism"`, `"tempo"`, … */
  readonly network: string
}

interface RpcNodeInfo {
  readonly currentBlockNumber: Hex
  readonly currentBlockTimestamp: number
  readonly currentBlockHash: Hash
  readonly hardFork: string
  readonly transactionOrder: string
  readonly environment: {
    readonly baseFee: Hex
    readonly chainId: number
    readonly gasLimit: Hex
    readonly gasPrice: Hex
  }
  readonly forkConfig: {
    readonly forkUrl: string | null
    readonly forkBlockNumber: number | null
    readonly forkRetryBackoff: number | null
  }
  readonly network: string
}

/**
 * Returns the node's configuration and head.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function nodeInfo(client: Client): Promise<AnvilNodeInfo> {
  const info = await request<RpcNodeInfo>(client, "anvil_nodeInfo")
  return {
    currentBlockNumber: hexToBigInt(info.currentBlockNumber),
    currentBlockTimestamp: BigInt(info.currentBlockTimestamp),
    currentBlockHash: info.currentBlockHash,
    hardFork: info.hardFork,
    transactionOrder: info.transactionOrder,
    environment: {
      baseFee: hexToBigInt(info.environment.baseFee),
      chainId: info.environment.chainId,
      gasLimit: hexToBigInt(info.environment.gasLimit),
      gasPrice: hexToBigInt(info.environment.gasPrice)
    },
    forkConfig: {
      forkUrl: info.forkConfig.forkUrl,
      forkBlockNumber: info.forkConfig.forkBlockNumber === null ? null : BigInt(info.forkConfig.forkBlockNumber),
      forkRetryBackoff: info.forkConfig.forkRetryBackoff
    },
    network: info.network
  }
}

/**
 * The node's identity, from `anvil_metadata`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AnvilMetadata {
  /** Such as `"anvil/v1.10.1"`. */
  readonly clientVersion: string
  readonly clientSemver: string
  readonly clientCommitSha: string
  readonly chainId: number
  /** Changes on every restart and every `anvil_reset`, so it tells two runs of one port apart. */
  readonly instanceId: Hash
  readonly latestBlockNumber: bigint
  readonly latestBlockHash: Hash
  readonly forkedNetwork: {
    readonly chainId: number
    readonly forkBlockNumber: bigint
    readonly forkBlockHash: Hash
  } | null
  /** The snapshots taken, by id: the block number and hash each reverts to. */
  readonly snapshots: Readonly<Record<string, readonly [bigint, Hash]>>
}

interface RpcMetadata extends Omit<AnvilMetadata, "latestBlockNumber" | "forkedNetwork" | "snapshots"> {
  readonly latestBlockNumber: number
  readonly forkedNetwork:
    | { readonly chainId: number; readonly forkBlockNumber: number; readonly forkBlockHash: Hash }
    | null
  readonly snapshots: Readonly<Record<string, readonly [number, Hash]>>
}

/**
 * Returns the node's identity: its version, instance id, head and snapshots.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function metadata(client: Client): Promise<AnvilMetadata> {
  const value = await request<RpcMetadata>(client, "anvil_metadata")
  return {
    ...value,
    latestBlockNumber: BigInt(value.latestBlockNumber),
    forkedNetwork: value.forkedNetwork === null
      ? null
      : { ...value.forkedNetwork, forkBlockNumber: BigInt(value.forkedNetwork.forkBlockNumber) },
    snapshots: Object.fromEntries(
      Object.entries(value.snapshots).map(([id, [number, hash]]) => [id, [BigInt(number), hash] as const])
    )
  }
}

/**
 * Returns the blob with a versioned hash, or `null` when the node has none.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function getBlobByHash(client: Client, parameters: { readonly hash: Hash }): Promise<Hex | null> {
  return request(client, "anvil_getBlobByHash", [parameters.hash])
}

/**
 * Returns the blobs of a transaction, or `null` when it has none.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function getBlobsByTransactionHash(
  client: Client,
  parameters: { readonly hash: Hash }
): Promise<ReadonlyArray<Hex> | null> {
  return request(client, "anvil_getBlobsByTransactionHash", [parameters.hash])
}
