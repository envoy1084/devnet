/**
 * Reorganisations, rollbacks and state dumps.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { Client, Hex, RpcTransactionRequest } from "viem"

import { request } from "../internal/request.ts"

/**
 * Replaces the last `depth` blocks with new ones holding `transactions`, each a signed transaction or a request
 * the node signs, placed in the block at `block` (0 is the first new block).
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function reorg(client: Client, parameters: {
  readonly depth: number
  readonly transactions?:
    | ReadonlyArray<{ readonly transaction: Hex | RpcTransactionRequest; readonly block: number }>
    | undefined
}): Promise<void> {
  const pairs = (parameters.transactions ?? []).map((entry) => [entry.transaction, entry.block])
  return request(client, "anvil_reorg", [parameters.depth, pairs])
}

/**
 * Removes the last `depth` blocks (1 by default).
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function rollback(client: Client, parameters: { readonly depth?: number | undefined } = {}): Promise<void> {
  return request(client, "anvil_rollback", [parameters.depth ?? 1])
}

/**
 * Returns the chain's state as gzipped JSON, with its historical states when `preserveHistorical` is set.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function dumpState(
  client: Client,
  parameters: { readonly preserveHistorical?: boolean | undefined } = {}
): Promise<Hex> {
  return request(
    client,
    "anvil_dumpState",
    parameters.preserveHistorical === undefined ? [] : [parameters.preserveHistorical]
  )
}
