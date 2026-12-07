/**
 * `simulateAt`: calls run at a future block time, without changing anything.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { Client, SimulateBlocksParameters, SimulateBlocksReturnType, StateOverride } from "viem"
import { getBlock, simulateBlocks } from "viem/actions"

import { DevnetActionError } from "../errors.ts"

/**
 * The calls of `simulateAt` and the time they run at: `at` (seconds), or `advance` seconds after the latest block;
 * by default, the time the next block would have.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type SimulateAtOptions<calls extends ReadonlyArray<unknown> = ReadonlyArray<unknown>> = {
  readonly calls: SimulateBlocksParameters<calls>["blocks"][number]["calls"]
  readonly at?: bigint | undefined
  readonly advance?: bigint | undefined
  readonly stateOverrides?: StateOverride | undefined
}

/**
 * The result of each call of `simulateAt`, decoded with its ABI: `status`, and `result` or `error`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type SimulateAtResult<calls extends ReadonlyArray<unknown> = ReadonlyArray<unknown>> = SimulateBlocksReturnType<
  calls
>[number]["calls"]

/**
 * Runs calls as if in the next block at a chosen time (`eth_simulateV1` with a block time override), without
 * mining, changing state or moving the clock.
 *
 * **When to use**
 *
 * Use to check what a contract does after a deadline or a lock expires, instead of moving every chain's clock and
 * reverting.
 *
 * **Gotchas**
 *
 * The time must be after the latest block's (`DevnetActionError` with kind `"InvalidParameters"` otherwise), since
 * `eth_simulateV1` only simulates blocks that follow it.
 *
 * **Example** (A lock checked an hour from now)
 *
 * ```ts
 * import { simulateAt } from "devnet/viem"
 *
 * const [result] = await simulateAt(client, {
 *   advance: 3600n,
 *   calls: [{ to: lock, abi: lockAbi, functionName: "check" }]
 * })
 * ```
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function simulateAt<const calls extends ReadonlyArray<unknown>>(
  client: Client,
  options: SimulateAtOptions<calls>
): Promise<SimulateAtResult<calls>> {
  const latest = await getBlock(client)
  const time = options.at ??
    (options.advance === undefined
      ? (await getBlock(client, { blockTag: "pending" })).timestamp
      : latest.timestamp + options.advance)
  // eth_simulateV1 refuses a block that is not after the latest one.
  if (time <= latest.timestamp) {
    throw new DevnetActionError({
      kind: "InvalidParameters",
      message: `simulateAt needs a time after the latest block (${latest.timestamp}); got ${time}.`
    })
  }
  const [block] = await simulateBlocks(client, {
    blocks: [{
      blockOverrides: { time, number: latest.number + BigInt(1) },
      calls: options.calls,
      ...(options.stateOverrides === undefined ? {} : { stateOverrides: options.stateOverrides })
    }],
    validation: false
  } as SimulateBlocksParameters<calls>)
  return block!.calls as SimulateAtResult<calls>
}
