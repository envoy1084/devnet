/**
 * Mining: blocks on demand, at exact times, and the mining mode.
 *
 * @stability unstable
 * @since 0.0.1
 */
import { type Block, type Client, formatBlock, type RpcBlock } from "viem"

import { request } from "../internal/request.ts"

/**
 * Mines `blocks` blocks (1 by default), the first at `timestamp` when given, and returns them.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function mineDetailed(
  client: Client,
  parameters: { readonly blocks?: number | undefined; readonly timestamp?: bigint | undefined } = {}
): Promise<ReadonlyArray<Block>> {
  const options = {
    blocks: parameters.blocks ?? 1,
    ...(parameters.timestamp === undefined ? {} : { timestamp: Number(parameters.timestamp) })
  }
  const blocks = await request<ReadonlyArray<RpcBlock>>(client, "anvil_mine_detailed", [options])
  return blocks.map((block) => formatBlock(block))
}

/**
 * Mines one block at exactly `timestamp` (seconds).
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function mineAt(client: Client, parameters: { readonly timestamp: bigint }): Promise<void> {
  await request(client, "evm_mine", [{ timestamp: Number(parameters.timestamp) }])
}

/**
 * Returns the interval mining period in seconds, or `null` when interval mining is off.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function getIntervalMining(client: Client): Promise<number | null> {
  return request(client, "anvil_getIntervalMining")
}

/**
 * Pauses or resumes every kind of mining.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function setMiningPaused(client: Client, parameters: { readonly paused: boolean }): Promise<void> {
  return request(client, "anvil_setMiningPaused", [parameters.paused])
}

/**
 * Returns whether mining is paused.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function getMiningPaused(client: Client): Promise<boolean> {
  return request(client, "anvil_getMiningPaused")
}
