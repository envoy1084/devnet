/**
 * Time: the node's clock and genesis time.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { Client } from "viem"

import { request } from "../internal/request.ts"

/**
 * Sets the node's clock to `timestamp` (seconds) and returns the offset from the wall clock, in seconds.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function setTime(client: Client, parameters: { readonly timestamp: bigint }): Promise<bigint> {
  return BigInt(await request<number>(client, "anvil_setTime", [Number(parameters.timestamp)]))
}

/**
 * Returns the genesis block's timestamp, in seconds.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function getGenesisTime(client: Client): Promise<bigint> {
  return BigInt(await request<number>(client, "anvil_getGenesisTime"))
}

/**
 * Returns when, on the wall clock, the last block was mined, in milliseconds.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function getLastBlockWallTime(client: Client): Promise<bigint> {
  return BigInt(await request<number>(client, "anvil_getLastBlockWallTime"))
}
