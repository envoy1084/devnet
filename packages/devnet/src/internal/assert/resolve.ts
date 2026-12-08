/**
 * Resolving what an assertion is given: a transaction as a hash, a receipt, a `send` result, a promise of one or a
 * function returning one; a call as a promise or a function.
 *
 * @since 0.0.1
 */
import type { Client, Hash, PublicClient, TransactionReceipt } from "viem"

/**
 * A transaction: its hash, its receipt, what `send` returns, or a promise or function of one of those.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type TxLike =
  | Hash
  | TransactionReceipt
  | { readonly receipt: TransactionReceipt }
  | Promise<Hash | TransactionReceipt | { readonly receipt: TransactionReceipt }>
  | (() => Promise<Hash | TransactionReceipt | { readonly receipt: TransactionReceipt }>)

/**
 * A call or transaction expected to revert: a promise, or a function returning one.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type CallLike = Promise<unknown> | (() => Promise<unknown>)

const isReceipt = (value: unknown): value is TransactionReceipt =>
  typeof value === "object" && value !== null && "transactionHash" in value && "status" in value

/**
 * The receipt a value stands for, when it stands for a transaction; `undefined` otherwise.
 *
 * @internal
 */
export const receiptOf = async (client: Client, value: unknown): Promise<TransactionReceipt | undefined> => {
  if (isReceipt(value)) return value
  if (typeof value === "object" && value !== null && isReceipt((value as { receipt?: unknown }).receipt)) {
    return (value as { receipt: TransactionReceipt }).receipt
  }
  if (typeof value === "string" && /^0x[0-9a-fA-F]{64}$/.test(value)) {
    // A sync send's receipt already exists; otherwise wait for it, bounded by viem's default timeout.
    return (client as PublicClient).waitForTransactionReceipt({ hash: value as Hash, pollingInterval: 50 })
  }
  return undefined
}

/**
 * Awaits a transaction and returns its receipt.
 *
 * @internal
 */
export const resolveTx = async (client: Client, tx: TxLike): Promise<TransactionReceipt> => {
  const value = typeof tx === "function" ? await tx() : await tx
  const receipt = await receiptOf(client, value)
  if (receipt === undefined) {
    throw new TypeError("devnet/assert: expected a transaction hash, a receipt or a send result")
  }
  return receipt
}

/**
 * Runs a call: its outcome, as a value or a rejection.
 *
 * @internal
 */
export const settle = async (
  call: CallLike
): Promise<{ readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly error: unknown }> => {
  try {
    return { ok: true, value: await (typeof call === "function" ? call() : call) }
  } catch (error) {
    return { ok: false, error }
  }
}
