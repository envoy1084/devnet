/**
 * Tempo: TIP-20 balances, fee tokens, the fee AMM and the development consensus. On Tempo nodes only, under
 * `client.devnet.tempo`.
 *
 * @stability unstable
 * @since 0.0.1
 */
import { type Address, type Client, type Hex, type LocalAccount, numberToHex } from "viem"
import { waitForTransactionReceipt } from "viem/actions"

import { DevnetActionError } from "../errors.ts"
import { request } from "../internal/request.ts"

/**
 * Sets an address's balance of a TIP-20 token.
 *
 * @stability unstable
 * @category tempo
 * @since 0.0.1
 */
export function dealTip20(
  client: Client,
  parameters: { readonly token: Address; readonly to: Address; readonly amount: bigint }
): Promise<void> {
  // anvil 1.10.1 takes the holder first, as for `anvil_dealERC20`.
  return request(client, "anvil_dealTIP20", [parameters.to, parameters.token, numberToHex(parameters.amount)])
}

/**
 * Sets the token an account pays fees in.
 *
 * @stability unstable
 * @category tempo
 * @since 0.0.1
 */
export function setFeeToken(
  client: Client,
  parameters: { readonly account: Address; readonly token: Address }
): Promise<void> {
  return request(client, "anvil_setFeeToken", [parameters.account, parameters.token])
}

/**
 * Sets the token a validator receives fees in.
 *
 * @stability unstable
 * @category tempo
 * @since 0.0.1
 */
export function setValidatorFeeToken(
  client: Client,
  parameters: { readonly validator: Address; readonly token: Address }
): Promise<void> {
  return request(client, "anvil_setValidatorFeeToken", [parameters.validator, parameters.token])
}

/**
 * Mints fee AMM liquidity for a pair of user and validator fee tokens.
 *
 * @stability unstable
 * @category tempo
 * @since 0.0.1
 */
export function setFeeAmmLiquidity(
  client: Client,
  parameters: { readonly userToken: Address; readonly validatorToken: Address; readonly amount: bigint }
): Promise<void> {
  return request(client, "anvil_setFeeAmmLiquidity", [
    parameters.userToken,
    parameters.validatorToken,
    numberToHex(parameters.amount)
  ])
}

/**
 * Creates a native TIP-20 token at `address`, with optional initial mints, and returns its address.
 *
 * @stability unstable
 * @category tempo
 * @since 0.0.1
 */
export function createToken(client: Client, parameters: {
  readonly address: Address
  readonly name: string
  readonly symbol: string
  readonly currency: string
  readonly quoteToken: Address
  readonly admin: Address
  readonly mint?: ReadonlyArray<{ readonly to: Address; readonly amount: bigint }> | undefined
}): Promise<Address> {
  return request(client, "anvil_tempoCreateToken", [{
    ...parameters,
    mint: (parameters.mint ?? []).map(({ amount, to }) => ({ to, amount: numberToHex(amount) }))
  }])
}

/**
 * The development consensus identity of a Tempo node.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface ConsensusIdentity {
  /** The compressed BLS12-381 G2 public key. */
  readonly identity: Hex
  /** The committee's ed25519 proposer key. */
  readonly proposer: Hex
  readonly fromEpoch: number
  readonly epochLength: number
  readonly participants: number
  readonly quorum: number
}

/**
 * Returns the node's development consensus identity.
 *
 * @stability unstable
 * @category tempo
 * @since 0.0.1
 */
export function consensusIdentity(client: Client): Promise<ConsensusIdentity> {
  return request(client, "anvil_tempoConsensusIdentity")
}

/**
 * Schedules a new development consensus identity and returns it.
 *
 * @stability unstable
 * @category tempo
 * @since 0.0.1
 */
export function rotateConsensusIdentity(client: Client): Promise<ConsensusIdentity> {
  return request(client, "anvil_tempoRotateConsensusIdentity")
}

/**
 * A finalized block with its certificate, as Tempo's consensus RPC returns it.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type CertifiedBlock = Readonly<Record<string, unknown>> & { readonly block: unknown }

/**
 * Returns the finalization certificate of a block height, or of the latest certified block.
 *
 * **Gotchas**
 *
 * Fails with code 503 until the node has finalized a block.
 *
 * @stability unstable
 * @category tempo
 * @since 0.0.1
 */
export function getFinalization(
  client: Client,
  parameters: { readonly height?: bigint | undefined } = {}
): Promise<CertifiedBlock> {
  const query = parameters.height === undefined ? "latest" : { height: Number(parameters.height) }
  return request(client, "consensus_getFinalization", [query])
}

/**
 * Returns the latest finalized and notarized blocks, `null` before the first.
 *
 * @stability unstable
 * @category tempo
 * @since 0.0.1
 */
export function getLatest(
  client: Client
): Promise<{ readonly finalized: CertifiedBlock | null; readonly notarized: CertifiedBlock | null }> {
  return request(client, "consensus_getLatest")
}

/**
 * Signs a raw Tempo transaction as the node's fee payer, without sending it, and returns the signed transaction.
 *
 * @stability unstable
 * @category tempo
 * @since 0.0.1
 */
export function signRawTransaction(client: Client, parameters: { readonly serializedTransaction: Hex }): Promise<Hex> {
  return request(client, "eth_signRawTransaction", [parameters.serializedTransaction])
}

/**
 * How Tempo's payment-lane classifier sees a transaction.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface TransactionClassification {
  readonly lane: "payment" | "general"
  readonly payment: boolean
  readonly reason?: "not_tempo" | "t5_not_active" | "unsupported_transaction_type" | "not_payment_lane" | undefined
}

/**
 * Classifies a raw transaction into Tempo's payment or general lane.
 *
 * @stability unstable
 * @category tempo
 * @since 0.0.1
 */
export function classifyTransaction(
  client: Client,
  parameters: { readonly serializedTransaction: Hex }
): Promise<TransactionClassification> {
  return request(client, "anvil_classifyTransaction", [parameters.serializedTransaction])
}

const pathUsd: Address = "0x20c0000000000000000000000000000000000000"

const feeTokenOf = (client: Client, token: Address | undefined): Address =>
  token ?? (client.chain as { readonly feeToken?: Address } | undefined)?.feeToken ?? pathUsd

const balanceOfSelector = "0x70a08231"

/**
 * Adds `amount` (base units; TIP-20 tokens have 6 decimals) to an address's fee-token balance without a
 * transaction, and returns the new balance. The token is the chain's fee token (PathUSD by default) unless named.
 * The token's `totalSupply` is not changed.
 *
 * @stability unstable
 * @category tempo
 * @since 0.0.1
 */
export async function fundFeeToken(
  client: Client,
  parameters: { readonly to: Address; readonly amount: bigint; readonly token?: Address | undefined }
): Promise<{ readonly token: Address; readonly balance: bigint }> {
  const token = feeTokenOf(client, parameters.token)
  const current = BigInt(
    await request<Hex>(client, "eth_call", [
      { to: token, data: `${balanceOfSelector}${parameters.to.slice(2).toLowerCase().padStart(64, "0")}` },
      "latest"
    ])
  )
  const balance = current + parameters.amount
  const engine = (client.transport as { readonly devnet?: { readonly engine?: string | undefined } }).devnet?.engine
  if (engine === "tempo-node") return fundFromFaucet(client, { token, to: parameters.to, current, target: balance })
  await dealTip20(client, { token, to: parameters.to, amount: balance })
  return { token, balance }
}

// The real Tempo node has no storage cheats: its faucet sends a fixed amount of every fee token per call, so the
// balance reaches at least the target.
async function fundFromFaucet(
  client: Client,
  parameters: { readonly token: Address; readonly to: Address; readonly current: bigint; readonly target: bigint }
): Promise<{ readonly token: Address; readonly balance: bigint }> {
  const balanceOf = async () =>
    BigInt(
      await request<Hex>(client, "eth_call", [
        { to: parameters.token, data: `${balanceOfSelector}${parameters.to.slice(2).toLowerCase().padStart(64, "0")}` },
        "latest"
      ])
    )
  let balance = parameters.current
  while (balance < parameters.target) {
    const hashes = await request<ReadonlyArray<Hex>>(client, "tempo_fundAddress", [parameters.to])
    for (const hash of hashes) await waitForTransactionReceipt(client, { hash, pollingInterval: 50 })
    const funded = await balanceOf()
    if (funded <= balance) {
      throw new DevnetActionError({
        kind: "InvalidParameters",
        message: `The Tempo node's faucet does not fund ${parameters.token}.`,
        hint: "it funds the fee tokens 0x20c0…0000 to 0x20c0…0003 and 0x20c0…6a37DA5C996874BE"
      })
    }
    balance = funded
  }
  return { token: parameters.token, balance }
}

/**
 * Sets an address's fee-token balance exactly, without a transaction: the chain's fee token unless `token` is named.
 *
 * @stability unstable
 * @category tempo
 * @since 0.0.1
 */
export function setFeeTokenBalance(
  client: Client,
  parameters: { readonly address: Address; readonly amount: bigint; readonly token?: Address | undefined }
): Promise<void> {
  return dealTip20(client, {
    token: feeTokenOf(client, parameters.token),
    to: parameters.address,
    amount: parameters.amount
  })
}

const feePayerCell = (client: Client) => {
  const cell = (client.transport as { readonly devnet?: { readonly feePayer?: { current: LocalAccount | undefined } } })
    .devnet?.feePayer
  if (cell === undefined) throw new Error("setFeePayer needs a devnet transport")
  return cell
}

/**
 * Has `account` pay the fees of this chain's transactions, signed client-side: every transaction that does not
 * choose its fee payer, and those asking for one (`feePayer: true`). `null` hands sponsorship back to the node's
 * `--tempo.fee-payer`, which signs only `feePayer: true` transactions.
 *
 * @stability unstable
 * @category tempo
 * @since 0.0.1
 */
export function setFeePayer(client: Client, parameters: { readonly account: LocalAccount | null }): void {
  feePayerCell(client).current = parameters.account ?? undefined
}

/**
 * The account `setFeePayer` set, or `undefined`.
 *
 * @stability unstable
 * @category tempo
 * @since 0.0.1
 */
export function getFeePayer(client: Client): LocalAccount | undefined {
  return feePayerCell(client).current
}
