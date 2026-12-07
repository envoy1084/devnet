/**
 * The transaction pool.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { Address, Client, RpcTransaction } from "viem"

import { request } from "../internal/request.ts"

/**
 * Removes every pending transaction.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function dropAllTransactions(client: Client): Promise<void> {
  return request(client, "anvil_dropAllTransactions")
}

/**
 * Removes the pending transactions of one sender.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function removePoolTransactions(client: Client, parameters: { readonly sender: Address }): Promise<void> {
  return request(client, "anvil_removePoolTransactions", [parameters.sender])
}

/**
 * The pending and queued transactions of one sender, by nonce.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface TxpoolContentFrom {
  readonly pending: Readonly<Record<string, RpcTransaction>>
  readonly queued: Readonly<Record<string, RpcTransaction>>
}

/**
 * Returns the pending and queued transactions of one sender.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function getTxpoolContentFrom(
  client: Client,
  parameters: { readonly address: Address }
): Promise<TxpoolContentFrom> {
  return request(client, "txpool_contentFrom", [parameters.address])
}

/**
 * Empties the transaction pool.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function clearTxpool(client: Client): Promise<void> {
  return request(client, "debug_clearTxpool")
}
