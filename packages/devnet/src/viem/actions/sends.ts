/**
 * Sends the node signs, or that viem has no action for.
 *
 * @stability unstable
 * @since 0.0.1
 */
import {
  type Address,
  type Client,
  formatTransactionReceipt,
  formatTransactionRequest,
  type Hash,
  type Hex,
  numberToHex,
  type RpcTransactionReceipt,
  type TransactionReceipt,
  type TransactionRequest
} from "viem"

import { request } from "../internal/request.ts"

/**
 * A transaction for the node to sign: `from` must be impersonated or one of the node's unlocked accounts.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type NodeSignedTransactionRequest = TransactionRequest & { readonly from: Address }

/**
 * Sends a transaction the node signs and returns its receipt once mined, in one request.
 *
 * **When to use**
 *
 * Use when the sender is impersonated or unlocked: viem's own `sendTransactionSync` polls for their receipts. For local
 * accounts, viem's `sendTransactionSync` already takes the one-request path.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function sendTransactionSync(
  client: Client,
  transaction: NodeSignedTransactionRequest
): Promise<TransactionReceipt> {
  const receipt = await request<RpcTransactionReceipt>(client, "eth_sendTransactionSync", [
    formatTransactionRequest(transaction)
  ])
  return formatTransactionReceipt(receipt)
}

/**
 * The conditions of `eth_sendRawTransactionConditional` (EIP-7796): the transaction is rejected unless they hold.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface TransactionConditions {
  /** Storage roots, or individual slots, that the accounts must have. */
  readonly knownAccounts?: Readonly<Record<Address, Hash | Readonly<Record<Hash, Hash>>>> | undefined
  readonly blockNumberMin?: bigint | undefined
  readonly blockNumberMax?: bigint | undefined
  readonly timestampMin?: bigint | undefined
  readonly timestampMax?: bigint | undefined
}

const quantity = (value: bigint | undefined) => value === undefined ? undefined : numberToHex(value)

/**
 * Sends a signed transaction that the node should accept only when `conditions` hold, and returns its hash.
 *
 * **Gotchas**
 *
 * anvil 1.10.1 parses the conditions but does not check them: the transaction is sent as by
 * `eth_sendRawTransaction`. Test the conditional path against a node that enforces EIP-7796.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function sendRawTransactionConditional(
  client: Client,
  parameters: { readonly serializedTransaction: Hex; readonly conditions: TransactionConditions }
): Promise<Hash> {
  const { conditions } = parameters
  return request(client, "eth_sendRawTransactionConditional", [parameters.serializedTransaction, {
    knownAccounts: conditions.knownAccounts ?? {},
    blockNumberMin: quantity(conditions.blockNumberMin),
    blockNumberMax: quantity(conditions.blockNumberMax),
    timestampMin: quantity(conditions.timestampMin),
    timestampMax: quantity(conditions.timestampMax)
  }])
}

/**
 * Replaces a pending transaction, found by its sender and nonce, with one at a new gas price and limit, and returns
 * the new hash.
 *
 * **Gotchas**
 *
 * `request.nonce` is required: anvil finds the pending transaction by it.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function resend(
  client: Client,
  parameters: {
    readonly request: NodeSignedTransactionRequest & { readonly nonce: number }
    readonly gasPrice?: bigint | undefined
    readonly gas?: bigint | undefined
  }
): Promise<Hash> {
  return request(client, "eth_resend", [
    formatTransactionRequest(parameters.request),
    quantity(parameters.gasPrice),
    quantity(parameters.gas)
  ])
}
