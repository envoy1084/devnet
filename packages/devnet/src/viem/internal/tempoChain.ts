/**
 * @since 0.0.1
 */
import { type Chain, type EIP1193RequestFn, type Hex, hexToBigInt, type LocalAccount, maxUint256 } from "viem"
import { Transaction } from "viem/tempo"

// viem's distance of a generated `validBefore`; anvil accepts up to 300 seconds past the block's timestamp.
const expiringNonceExpiry = BigInt(270)

// viem's hook returns `undefined` when it has nothing to retry after a failed fill.
type Hook = (
  request: Record<string, unknown>,
  context: { readonly client: { request: (args: never) => Promise<unknown> } }
) => Promise<Record<string, unknown> | undefined>

/**
 * A Tempo chain whose expiring nonces are valid on chain time: viem dates a generated `validBefore` from the wall
 * clock, which a devnet's chain (pinned genesis, `clock.advance`) does not follow, so anvil would refuse every
 * sponsored or concurrent transaction. A `validBefore` the caller gave is kept.
 *
 * @internal
 */
export const withChainTime = <const chain extends Chain>(chain: chain): chain => {
  const hook = chain.prepareTransactionRequest
  if (!Array.isArray(hook)) return chain
  const [prepare, options] = hook as unknown as readonly [Hook, unknown]
  const wrapped: Hook = async (request, context) => {
    // A sponsor set with `setFeePayer` pays for every transaction that does not choose (`feePayer: false` opts out),
    // and for one that asked for the node's (`feePayer: true`).
    const sponsor = (context.client as {
      readonly transport?: { readonly devnet?: { readonly feePayer?: { readonly current?: LocalAccount } } }
    })
      .transport?.devnet?.feePayer?.current
    if (sponsor !== undefined && (request.feePayer === undefined || request.feePayer === true)) {
      request.feePayer = sponsor
    }
    const given = request.validBefore
    const prepared = await prepare(request, context)
    if (prepared === undefined) return prepared
    if (given === undefined && prepared.nonceKey === maxUint256 && prepared.validBefore !== undefined) {
      const block = await context.client.request(
        { method: "eth_getBlockByNumber", params: ["latest", false] } as never
      ) as { readonly timestamp: Hex }
      prepared.validBefore = Number(hexToBigInt(block.timestamp) + expiringNonceExpiry)
    }
    return prepared
  }
  return { ...chain, prepareTransactionRequest: [wrapped, options] } as chain
}

/**
 * Has the node co-sign a sponsored transaction a client serialized without its fee payer (`feePayer: true`, a `0x78`
 * envelope): anvil signs it with its `--tempo.fee-payer` key (`eth_signRawTransaction`), then it is broadcast.
 *
 * @internal
 */
export const withNodeSponsorship = (request: EIP1193RequestFn): EIP1193RequestFn =>
  (async (args, options) => {
    const params = args.params as ReadonlyArray<unknown> | undefined
    const raw = params?.[0]
    if (
      (args.method === "eth_sendRawTransaction" || args.method === "eth_sendRawTransactionSync") &&
      typeof raw === "string" && raw.startsWith("0x78")
    ) {
      // viem hands a relay the 0x78 fee-payer envelope; anvil co-signs the same transaction as a 0x76 envelope whose
      // fee-payer signature is missing.
      const transaction = Transaction.deserialize(raw as never) as { readonly signature?: unknown }
      const unsponsored = await Transaction.serialize(
        { ...transaction, feePayerSignature: null } as never,
        transaction.signature as never
      )
      const signed = await request({ method: "eth_signRawTransaction", params: [unsponsored] } as never, options)
      return request({ method: args.method, params: [signed, ...params!.slice(1)] } as never, options)
    }
    return request(args, options)
  }) as EIP1193RequestFn
