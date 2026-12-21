/**
 * `send`: one call that sends a transaction, waits for it without polling, and decodes a revert down to the call
 * that failed.
 *
 * @stability unstable
 * @since 0.0.1
 */
import {
  type Account,
  type Address,
  type Chain,
  type Client,
  formatTransactionReceipt,
  formatTransactionRequest,
  type Hash,
  type Hex,
  hexToBigInt,
  type RpcBlock,
  type RpcTransactionReceipt,
  type TransactionReceipt,
  type TransactionRequest
} from "viem"
import { prepareTransactionRequest } from "viem/actions"

import { DevnetActionError, TransactionRevertedError } from "../errors.ts"
import { request } from "../internal/request.ts"
import { decodeFrame, deepestFailure } from "../internal/revert.ts"
import { getAbiRegistry } from "../registry.ts"
import { traceTransaction } from "./tracing.ts"

/**
 * The transaction `send` sends: a local account signs it, an address (impersonated or unlocked) has the node sign
 * it.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type SendParameters = Omit<TransactionRequest, "from"> & {
  /** The sender; the client's account by default. */
  readonly account?: Account | Address | undefined
  /**
   * `"auto"` (the default) waits for the node to mine the transaction; `"now"` mines a block for it, which is the
   * only way to send in manual mining mode.
   */
  readonly mine?: "auto" | "now" | undefined
  /** How long `"auto"` waits for the transaction to be mined, in milliseconds: 10 000 by default. */
  readonly timeout?: number | undefined
}

/**
 * The outcome of `send`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SendReturnType {
  readonly hash: Hash
  readonly receipt: TransactionReceipt
}

const senderOf = (client: Client, account: Account | Address | undefined): Account | Address => {
  const sender = account ?? client.account
  if (sender === undefined) {
    throw new DevnetActionError({
      kind: "InvalidParameters",
      message: "send needs an account: pass `account` or create the client with one."
    })
  }
  return sender
}

const isLocal = (sender: Account | Address): sender is Account & { readonly type: "local" } =>
  typeof sender === "object" && sender.type === "local"

const signed = async (client: Client, sender: Account, transaction: Omit<TransactionRequest, "from">): Promise<Hex> => {
  const prepared = await prepareTransactionRequest(client as Client<any, Chain | undefined>, {
    ...transaction,
    account: sender,
    chain: client.chain
  } as never)
  // The chain's serializer: Tempo's 0x76 transactions (and other families' types) are not viem's defaults.
  return sender.signTransaction!(prepared as never, { serializer: client.chain?.serializers?.transaction } as never)
}

const nodeRequest = (sender: Account | Address, transaction: Omit<TransactionRequest, "from">) =>
  // `Omit` flattens viem's request union; the fields are the caller's own request, so it is one of its members.
  formatTransactionRequest(
    { ...transaction, from: typeof sender === "string" ? sender : sender.address } as TransactionRequest
  )

// EIP-7966's timeout (code 4) from a sync send, or the abort of a request bounded by `AbortSignal.timeout`.
const isTimeout = (error: unknown): boolean => {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if ((cause as { readonly code?: unknown }).code === 4 || cause.name === "TimeoutError") return true
  }
  return false
}

const notMined = async (client: Client, error: unknown): Promise<never> => {
  const [automine, interval] = await Promise.all([
    request<boolean>(client, "anvil_getAutomine"),
    request<number | null>(client, "anvil_getIntervalMining")
  ])
  if (!automine && (interval === null || interval === 0)) {
    throw new DevnetActionError({
      kind: "NotMined",
      message: "The transaction was not mined: the chain is in manual mining mode.",
      hint: "Pass `mine: \"now\"`, or mine a block yourself.",
      cause: error instanceof Error ? error : undefined
    })
  }
  throw error
}

// anvil fills a transaction's tip with `eth_maxPriorityFeePerGas`, a fixed 1 gwei, but its fee cap with its gas
// price, so on a chain whose base fee plus minimum tip is below 1 gwei (`disableMinPriorityFee`, an L2-like base fee)
// the tip is above the cap and viem refuses the transaction. The node's real tip is its gas price over the base fee.
const withFees = async (
  client: Client,
  transaction: Omit<TransactionRequest, "from">
): Promise<Omit<TransactionRequest, "from">> => {
  if (
    transaction.type === "legacy" || transaction.type === "eip2930" || transaction.gasPrice !== undefined ||
    transaction.maxFeePerGas !== undefined || transaction.maxPriorityFeePerGas !== undefined
  ) return transaction
  const [pending, gasPrice] = await Promise.all([
    request<RpcBlock>(client, "eth_getBlockByNumber", ["pending", false]),
    request<Hex>(client, "eth_gasPrice")
  ])
  if (pending.baseFeePerGas === null) return transaction
  const baseFee = hexToBigInt(pending.baseFeePerGas)
  const price = hexToBigInt(gasPrice)
  const tip = price > baseFee ? price - baseFee : BigInt(0)
  // `Omit` flattens viem's request union; adding EIP-1559 fees to a request without fees keeps it one of its members.
  return { ...transaction, maxFeePerGas: baseFee * BigInt(2) + tip, maxPriorityFeePerGas: tip } as typeof transaction
}

const sendAndMine = async (
  client: Client,
  sender: Account | Address,
  transaction: Omit<TransactionRequest, "from">
) => {
  const hash = isLocal(sender)
    ? await request<Hash>(client, "eth_sendRawTransaction", [await signed(client, sender, transaction)])
    : await request<Hash>(client, "eth_sendTransaction", [nodeRequest(sender, transaction)])
  await request(client, "anvil_mine", ["0x1", "0x0"])
  return request<RpcTransactionReceipt>(client, "eth_getTransactionReceipt", [hash])
}

const sendSync = async (
  client: Client,
  sender: Account | Address,
  transaction: Omit<TransactionRequest, "from">,
  timeout: number
) => {
  try {
    if (isLocal(sender)) {
      const raw = await signed(client, sender, transaction)
      return await request<RpcTransactionReceipt>(client, "eth_sendRawTransactionSync", [raw, timeout])
    }
    // `eth_sendTransactionSync` takes no timeout, so the request itself is aborted after `timeout`.
    const bounded = client.scope({ signal: AbortSignal.timeout(timeout) })
    return await request<RpcTransactionReceipt>(bounded, "eth_sendTransactionSync", [nodeRequest(sender, transaction)])
  } catch (error) {
    if (isTimeout(error)) return notMined(client, error)
    throw error
  }
}

/**
 * Sends a transaction and returns its receipt, throwing `TransactionRevertedError` when it reverts.
 *
 * **Details**
 *
 * The transaction is sent with `eth_sendRawTransactionSync` (local accounts) or `eth_sendTransactionSync`
 * (impersonated and unlocked addresses), so the receipt comes back in the same request, without polling. On a
 * revert, the transaction is traced and the deepest failing call is decoded with the client's ABI registry, so the
 * error names the contract, the function and the custom error that actually reverted, not just the outer call.
 * A request without fees tips the node's own tip (its gas price over the pending base fee) and caps the fee at
 * twice the pending base fee plus that tip, so it works on chains with L2-like fees; fees you pass are kept.
 *
 * **Gotchas**
 *
 * In manual mining mode nothing mines the transaction: pass `mine: "now"`, or `send` throws `DevnetActionError`
 * with kind `"NotMined"` after `timeout`. The gas is viem's estimate: a transaction that reverts fails the estimate,
 * with viem's error, before it is sent, so pass `gas` to send one that reverts. anvil can also estimate too low for
 * code that branches on `gasleft()`.
 *
 * **Example** (Sending and reading the revert)
 *
 * ```ts
 * import { send, TransactionRevertedError } from "devnet/viem"
 *
 * try {
 *   await send(client, { to: vault, data })
 * } catch (error) {
 *   if (error instanceof TransactionRevertedError) console.log(error.frame?.errorName)
 * }
 * ```
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function send(client: Client, parameters: SendParameters): Promise<SendReturnType> {
  const { account, mine, timeout, ...requested } = parameters
  const sender = senderOf(client, account)
  const transaction = await withFees(client, requested)
  const rpcReceipt = mine === "now"
    ? await sendAndMine(client, sender, transaction)
    : await sendSync(client, sender, transaction, timeout ?? 10_000)
  const receipt = formatTransactionReceipt(rpcReceipt)
  if (receipt.status === "success") return { hash: receipt.transactionHash, receipt }

  let trace
  try {
    trace = await traceTransaction(client, { hash: receipt.transactionHash })
  } catch (error) {
    // A failed trace (a pruned or forked block) must not hide the revert.
    throw new TransactionRevertedError({ receipt, frame: undefined, cause: error instanceof Error ? error : undefined })
  }
  const { depth, frame } = deepestFailure(trace)
  throw new TransactionRevertedError({ receipt, frame: decodeFrame(frame, depth, getAbiRegistry(client)) })
}
