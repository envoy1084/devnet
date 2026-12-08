/**
 * Tempo chains as effects: fee tokens funded without a transaction, the account that sponsors fees, TIP-20 tokens and
 * the development consensus identity. Every verb takes a Tempo chain's handle and fails with `Unsupported` on a chain
 * of another family; `Devnet.chain` types the handle, so that is a type error too.
 *
 * **Example** (A test account that holds no fee token, sponsored for one scope)
 *
 * ```ts
 * const pay = yield* Devnet.chain(Local, "pay")
 * yield* Tempo.fundFeeToken(pay, { to: alice.address, amount: BigInt(1_000_000) })
 * yield* Tempo.withFeePayer(pay, sponsor)
 * ```
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import type * as Scope from "effect/Scope"
import type { Address, Hex, LocalAccount } from "viem"

import * as Actions from "../viem/actions/tempo.ts"
import * as Chain from "./Chain.ts"
import * as DevnetError from "./DevnetError.ts"

/**
 * The handle of a Tempo chain.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type TempoChain = Chain.Handle<string, any> & { readonly family: "tempo" }

/**
 * The consensus identity of a Tempo chain, as anvil reports it.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ConsensusIdentity = Actions.ConsensusIdentity

/**
 * A finalized block with its certificate, as Tempo's consensus RPC returns it.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type CertifiedBlock = Actions.CertifiedBlock

/**
 * How Tempo's payment-lane classifier sees a transaction.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type TransactionClassification = Actions.TransactionClassification

/**
 * The parameters of `createToken`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type CreateTokenParameters = Parameters<typeof Actions.createToken>[1]

const tempoOnly = (chain: Chain.Handle<string, any>, method: string) =>
  chain.family === "tempo" ? Effect.void : Effect.fail(
    new DevnetError.DevnetError({
      module: "Tempo",
      method,
      reason: new DevnetError.Unsupported({
        capability: `Tempo.${method}`,
        engine: `${chain.family} chain "${chain.name}"`
      })
    })
  )

const onTempo = <A>(
  chain: Chain.Handle<string, any>,
  method: string,
  f: (client: Parameters<typeof Actions.dealTip20>[0]) => Promise<A>
): Effect.Effect<A, DevnetError.DevnetError> => Effect.andThen(tempoOnly(chain, method), chain.use(f))

/**
 * Adds `amount` to an address's fee-token balance without a transaction (the chain's fee token unless `token` is
 * named), and returns the token and the new balance.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export const fundFeeToken: {
  (
    parameters: { readonly to: Address; readonly amount: bigint; readonly token?: Address | undefined }
  ): (
    chain: TempoChain
  ) => Effect.Effect<{ readonly token: Address; readonly balance: bigint }, DevnetError.DevnetError>
  (
    chain: TempoChain,
    parameters: { readonly to: Address; readonly amount: bigint; readonly token?: Address | undefined }
  ): Effect.Effect<{ readonly token: Address; readonly balance: bigint }, DevnetError.DevnetError>
} = dual(
  2,
  (chain: TempoChain, parameters: Parameters<typeof Actions.fundFeeToken>[1]) =>
    onTempo(chain, "fundFeeToken", (client) => Actions.fundFeeToken(client, parameters))
)

/**
 * Sets an address's fee-token balance exactly, without a transaction.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export const setFeeTokenBalance: {
  (
    parameters: { readonly address: Address; readonly amount: bigint; readonly token?: Address | undefined }
  ): (chain: TempoChain) => Effect.Effect<void, DevnetError.DevnetError>
  (
    chain: TempoChain,
    parameters: { readonly address: Address; readonly amount: bigint; readonly token?: Address | undefined }
  ): Effect.Effect<void, DevnetError.DevnetError>
} = dual(
  2,
  (chain: TempoChain, parameters: Parameters<typeof Actions.setFeeTokenBalance>[1]) =>
    onTempo(chain, "setFeeTokenBalance", (client) => Actions.setFeeTokenBalance(client, parameters))
)

/**
 * Sets the token an account pays fees in, without a transaction.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export const setFeeToken: {
  (
    parameters: { readonly account: Address; readonly token: Address }
  ): (chain: TempoChain) => Effect.Effect<void, DevnetError.DevnetError>
  (
    chain: TempoChain,
    parameters: { readonly account: Address; readonly token: Address }
  ): Effect.Effect<void, DevnetError.DevnetError>
} = dual(
  2,
  (chain: TempoChain, parameters: Parameters<typeof Actions.setFeeToken>[1]) =>
    onTempo(chain, "setFeeToken", (client) => Actions.setFeeToken(client, parameters))
)

/**
 * Sets the token a validator receives fees in, without a transaction.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export const setValidatorFeeToken: {
  (
    parameters: { readonly validator: Address; readonly token: Address }
  ): (chain: TempoChain) => Effect.Effect<void, DevnetError.DevnetError>
  (
    chain: TempoChain,
    parameters: { readonly validator: Address; readonly token: Address }
  ): Effect.Effect<void, DevnetError.DevnetError>
} = dual(
  2,
  (chain: TempoChain, parameters: Parameters<typeof Actions.setValidatorFeeToken>[1]) =>
    onTempo(chain, "setValidatorFeeToken", (client) => Actions.setValidatorFeeToken(client, parameters))
)

/**
 * Mints fee AMM liquidity for a pair of user and validator fee tokens, without a transaction.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export const setFeeAmmLiquidity: {
  (
    parameters: { readonly userToken: Address; readonly validatorToken: Address; readonly amount: bigint }
  ): (chain: TempoChain) => Effect.Effect<void, DevnetError.DevnetError>
  (
    chain: TempoChain,
    parameters: { readonly userToken: Address; readonly validatorToken: Address; readonly amount: bigint }
  ): Effect.Effect<void, DevnetError.DevnetError>
} = dual(
  2,
  (chain: TempoChain, parameters: Parameters<typeof Actions.setFeeAmmLiquidity>[1]) =>
    onTempo(chain, "setFeeAmmLiquidity", (client) => Actions.setFeeAmmLiquidity(client, parameters))
)

/**
 * Creates a TIP-20 token at an address, without a transaction, and returns its address.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export const createToken: {
  (parameters: CreateTokenParameters): (chain: TempoChain) => Effect.Effect<Address, DevnetError.DevnetError>
  (chain: TempoChain, parameters: CreateTokenParameters): Effect.Effect<Address, DevnetError.DevnetError>
} = dual(
  2,
  (chain: TempoChain, parameters: CreateTokenParameters) =>
    onTempo(chain, "createToken", (client) => Actions.createToken(client, parameters))
)

/**
 * The chain's development consensus identity.
 *
 * @stability unstable
 * @category getters
 * @since 0.0.1
 */
export const consensusIdentity = (chain: TempoChain): Effect.Effect<ConsensusIdentity, DevnetError.DevnetError> =>
  onTempo(chain, "consensusIdentity", Actions.consensusIdentity)

/**
 * Schedules a new development consensus identity and returns it.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export const rotateConsensusIdentity = (
  chain: TempoChain
): Effect.Effect<ConsensusIdentity, DevnetError.DevnetError> =>
  onTempo(chain, "rotateConsensusIdentity", Actions.rotateConsensusIdentity)

/**
 * Returns the finalization certificate of a block height, or of the latest certified block.
 *
 * **Gotchas**
 *
 * Fails until the chain has finalized a block: mine one first.
 *
 * @stability unstable
 * @category getters
 * @since 0.0.1
 */
export const getFinalization: {
  (
    parameters?: { readonly height?: bigint | undefined }
  ): (chain: TempoChain) => Effect.Effect<CertifiedBlock, DevnetError.DevnetError>
  (
    chain: TempoChain,
    parameters?: { readonly height?: bigint | undefined }
  ): Effect.Effect<CertifiedBlock, DevnetError.DevnetError>
} = dual(
  (args) => Chain.isHandle(args[0]),
  (chain: TempoChain, parameters?: Parameters<typeof Actions.getFinalization>[1]) =>
    onTempo(chain, "getFinalization", (client) => Actions.getFinalization(client, parameters))
)

/**
 * Classifies a raw transaction into Tempo's payment or general lane.
 *
 * @stability unstable
 * @category getters
 * @since 0.0.1
 */
export const classifyTransaction: {
  (
    parameters: { readonly serializedTransaction: Hex }
  ): (chain: TempoChain) => Effect.Effect<TransactionClassification, DevnetError.DevnetError>
  (
    chain: TempoChain,
    parameters: { readonly serializedTransaction: Hex }
  ): Effect.Effect<TransactionClassification, DevnetError.DevnetError>
} = dual(
  2,
  (chain: TempoChain, parameters: Parameters<typeof Actions.classifyTransaction>[1]) =>
    onTempo(chain, "classifyTransaction", (client) => Actions.classifyTransaction(client, parameters))
)

/**
 * The account that sponsors this client's transactions, if one is set.
 *
 * @stability unstable
 * @category getters
 * @since 0.0.1
 */
export const feePayer = (
  chain: TempoChain
): Effect.Effect<LocalAccount | undefined, DevnetError.DevnetError> =>
  Effect.map(tempoOnly(chain, "feePayer"), () => chain.transport.feePayer.current)

/**
 * Sponsors the chain client's transactions with `account` until the scope closes, then restores the previous
 * sponsor, which it returns. The client signs for the sponsor itself: transactions of accounts that hold no fee token
 * go through. Pass `null` to send unsponsored meanwhile. A revert of the devnet restores the sponsor of the snapshot's
 * time.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export const withFeePayer: {
  (
    account: LocalAccount | null
  ): (chain: TempoChain) => Effect.Effect<SponsorChange, DevnetError.DevnetError, Scope.Scope>
  (
    chain: TempoChain,
    account: LocalAccount | null
  ): Effect.Effect<SponsorChange, DevnetError.DevnetError, Scope.Scope>
} = dual(2, (chain: TempoChain, account: LocalAccount | null) =>
  Effect.andThen(
    tempoOnly(chain, "withFeePayer"),
    Effect.acquireRelease(
      Effect.sync((): SponsorChange => {
        const previous = chain.transport.feePayer.current
        chain.transport.feePayer.current = account ?? undefined
        return { previous }
      }),
      ({ previous }) => Effect.sync(() => (chain.transport.feePayer.current = previous))
    )
  ))

/**
 * What `withFeePayer` replaced: the sponsor it restores when its scope closes.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SponsorChange {
  readonly previous: LocalAccount | undefined
}

/**
 * The Tempo verbs bound to one chain: `pay.tempo` on a Tempo chain's handle from `Devnet.chain`, the counterpart of
 * the Promise handle's `devnet.pay.tempo`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Verbs {
  readonly fundFeeToken: (
    parameters: { readonly to: Address; readonly amount: bigint; readonly token?: Address | undefined }
  ) => Effect.Effect<{ readonly token: Address; readonly balance: bigint }, DevnetError.DevnetError>
  readonly setFeeTokenBalance: (
    parameters: { readonly address: Address; readonly amount: bigint; readonly token?: Address | undefined }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly setFeeToken: (
    parameters: { readonly account: Address; readonly token: Address }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly setValidatorFeeToken: (
    parameters: { readonly validator: Address; readonly token: Address }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly setFeeAmmLiquidity: (
    parameters: { readonly userToken: Address; readonly validatorToken: Address; readonly amount: bigint }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly createToken: (parameters: CreateTokenParameters) => Effect.Effect<Address, DevnetError.DevnetError>
  readonly getFinalization: (
    parameters?: { readonly height?: bigint | undefined }
  ) => Effect.Effect<CertifiedBlock, DevnetError.DevnetError>
  readonly classifyTransaction: (
    parameters: { readonly serializedTransaction: Hex }
  ) => Effect.Effect<TransactionClassification, DevnetError.DevnetError>
  readonly consensusIdentity: Effect.Effect<ConsensusIdentity, DevnetError.DevnetError>
  readonly rotateConsensusIdentity: Effect.Effect<ConsensusIdentity, DevnetError.DevnetError>
  readonly feePayer: Effect.Effect<LocalAccount | undefined, DevnetError.DevnetError>
  readonly withFeePayer: (
    account: LocalAccount | null
  ) => Effect.Effect<SponsorChange, DevnetError.DevnetError, Scope.Scope>
}

/**
 * Binds the verbs to a Tempo chain's handle.
 *
 * @internal
 */
export const verbs = (chain: TempoChain): Verbs => ({
  fundFeeToken: (parameters) => fundFeeToken(chain, parameters),
  setFeeTokenBalance: (parameters) => setFeeTokenBalance(chain, parameters),
  setFeeToken: (parameters) => setFeeToken(chain, parameters),
  setValidatorFeeToken: (parameters) => setValidatorFeeToken(chain, parameters),
  setFeeAmmLiquidity: (parameters) => setFeeAmmLiquidity(chain, parameters),
  createToken: (parameters) => createToken(chain, parameters),
  getFinalization: (parameters) => getFinalization(chain, parameters),
  classifyTransaction: (parameters) => classifyTransaction(chain, parameters),
  consensusIdentity: consensusIdentity(chain),
  rotateConsensusIdentity: rotateConsensusIdentity(chain),
  feePayer: feePayer(chain),
  withFeePayer: (account) => withFeePayer(chain, account)
})
