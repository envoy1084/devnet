/**
 * How a transaction changed balances: exact per transaction from the `prestateTracer` diff, even when other
 * transactions share its block; without a tracer, from the block before and the block itself when the transaction is
 * alone in it.
 *
 * @since 0.0.1
 */
import { type Address, type Client, type Hex, hexToBigInt, type PublicClient, type TransactionReceipt } from "viem"

import { MultipleTransactionsInBlockError } from "../../viem/errors.ts"
import { request } from "../../viem/internal/request.ts"

type Diff = {
  readonly pre: Readonly<Record<string, { readonly balance?: Hex }>>
  readonly post: Readonly<Record<string, { readonly balance?: Hex }>>
}

const lowerKeys = <A>(record: Readonly<Record<string, A>>) =>
  new Map(Object.entries(record).map(([key, value]) => [key.toLowerCase(), value]))

/**
 * Fails when the transaction shares its block, which block-level reads cannot tell apart.
 *
 * @internal
 */
export const aloneInBlock = async (client: Client, receipt: TransactionReceipt) => {
  const count = await (client as PublicClient).getBlockTransactionCount({ blockNumber: receipt.blockNumber })
  if (count !== 1) throw new MultipleTransactionsInBlockError({ blockNumber: receipt.blockNumber, count })
}

/**
 * Each address's ether balance change in the transaction, by lowercase address.
 *
 * @internal
 */
export const etherChanges = async (
  client: Client,
  receipt: TransactionReceipt,
  addresses: ReadonlyArray<Address>
): Promise<ReadonlyMap<string, bigint>> => {
  const diff = await request<Diff>(client, "debug_traceTransaction", [receipt.transactionHash, {
    tracer: "prestateTracer",
    tracerConfig: { diffMode: true }
  }]).catch(() => undefined)
  const changes = new Map<string, bigint>()
  if (diff !== undefined) {
    const pre = lowerKeys(diff.pre)
    const post = lowerKeys(diff.post)
    for (const address of addresses) {
      const key = address.toLowerCase()
      const before = pre.get(key)?.balance
      const after = post.get(key)?.balance
      // diffMode lists only what changed: a missing post balance is the pre one, a missing pre account was empty.
      const from = before === undefined ? BigInt(0) : hexToBigInt(before)
      const to = after === undefined ? from : hexToBigInt(after)
      changes.set(key, post.has(key) || pre.has(key) ? to - from : BigInt(0))
    }
    return changes
  }
  await aloneInBlock(client, receipt)
  for (const address of addresses) {
    const [before, after] = await Promise.all([
      (client as PublicClient).getBalance({ address, blockNumber: receipt.blockNumber - BigInt(1) }),
      (client as PublicClient).getBalance({ address, blockNumber: receipt.blockNumber })
    ])
    changes.set(address.toLowerCase(), after - before)
  }
  return changes
}

/**
 * What the sender paid in fees: gas at its effective price, and the L1 data fee on OP Stack chains.
 *
 * @internal
 */
export const feeOf = (receipt: TransactionReceipt): bigint =>
  receipt.gasUsed * receipt.effectiveGasPrice + ((receipt as { readonly l1Fee?: bigint | null }).l1Fee ?? BigInt(0))
