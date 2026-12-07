/**
 * Tempo: TIP-20 balances, fee tokens, the fee AMM and the development consensus. On Tempo nodes only, under
 * `client.devnet.tempo`.
 *
 * @stability unstable
 * @since 0.0.1
 */
import { type Address, type Client, type Hex, numberToHex } from "viem"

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
