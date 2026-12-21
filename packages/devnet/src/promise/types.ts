/**
 * The types of the Promise handles.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { Abi, Address, Chain as ViemChain, Client as ViemClient, Hex, JsonRpcAccount, LocalAccount } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import type * as Chain from "../effect/Chain.ts"
import type { FamilyName } from "../effect/internal/chainConfig.ts"
import type { SnapshotValue } from "../effect/internal/snapshotStore.ts"
import type * as Logs from "../effect/Logs.ts"
import type * as Tempo from "../effect/Tempo.ts"
import type { DeployArtifactParameters, DeployArtifactReturnType } from "../viem/actions/deploy.ts"
import type { SendParameters, SendReturnType } from "../viem/actions/send.ts"
import type { SimulateAtOptions, SimulateAtResult } from "../viem/actions/simulateAt.ts"
import type { DevnetClient } from "../viem/client.ts"
import type { SafeProposal, SafeWallet as ViemSafeWallet, SafeWalletOptions } from "../viem/safeWallet.ts"
import type { TransportHandle } from "../viem/transport.ts"
import type { DevnetWallet, DevnetWalletOptions } from "../viem/wallet.ts"

/**
 * The trailing options of every async member: `signal` aborts the call, which then rejects with `signal.reason`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface CallOptions {
  readonly signal?: AbortSignal | undefined
}

/**
 * A chain of a running devnet: its viem client and details, and Promise verbs for the anvil operations tests use
 * most.
 *
 * **Details**
 *
 * `client`, `chain`, `transport` and `accounts` are the same objects as on the Effect handle. Every async member
 * rejects with a `DevnetError` (`isDevnetError(error)`, then `error.reason._tag`), with `signal.reason` when its
 * signal aborts, and with reason `Disposed` after the devnet stopped; the client's own calls reject with viem's
 * errors, and with `ClientClosedError` after the devnet stopped.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface ChainHandle<out Name extends string = string, out Client = DevnetClient> {
  readonly name: Name
  readonly devnet: string
  readonly chainId: number
  readonly family: FamilyName
  readonly hardfork: string
  readonly parent: string | undefined
  readonly chain: ViemChain
  readonly client: Client
  readonly transport: TransportHandle
  readonly rpcUrl: string
  readonly wsUrl: string
  readonly accounts: ReadonlyArray<PrivateKeyAccount>
  /** The node's log lines: the buffered ones, then new ones, until the devnet stops or `signal` aborts. */
  readonly logs: (options?: CallOptions) => AsyncIterable<Logs.LogLine>
  readonly status: (options?: CallOptions) => Promise<Chain.Status>
  /** Restarts the node on the same port; the client keeps working. Counterpart: `Chain.Handle.restart`. */
  readonly restart: (options?: CallOptions) => Promise<void>
  /** Runs viem calls with a client bound to the call's signal, so aborting stops its requests and polling. */
  readonly use: <A>(
    f: (client: Client, signal: AbortSignal) => PromiseLike<A>,
    options?: CallOptions
  ) => Promise<A>
  /** Mines `blocks` blocks (1 by default), `interval` seconds apart (the chain's `timestampInterval` by default). */
  readonly mine: (
    params?: { readonly blocks?: number | undefined; readonly interval?: number | undefined },
    options?: CallOptions
  ) => Promise<void>
  readonly setBalance: (
    params: { readonly address: Address; readonly value: bigint },
    options?: CallOptions
  ) => Promise<void>
  /**
   * Impersonates an address until the returned account is disposed (`await using`) or the devnet stops. With
   * `lendEther`, its balance is topped up meanwhile and set back exactly afterwards.
   */
  readonly impersonate: (
    params: { readonly address: Address; readonly lendEther?: bigint | undefined },
    options?: CallOptions
  ) => Promise<JsonRpcAccount & AsyncDisposable>
  /** Funds an address without a transaction: `ether`, and exact `tokens` balances. Counterpart: `Chain.Handle.fund`. */
  readonly fund: (
    params: {
      readonly address: Address
      readonly ether?: bigint | undefined
      readonly tokens?: Readonly<Record<Address, bigint>> | undefined
      readonly mine?: boolean | undefined
    },
    options?: CallOptions
  ) => Promise<void>
  /** Sets an ERC-20 allowance and checks it. */
  readonly setAllowance: (
    params: { readonly token: Address; readonly owner: Address; readonly spender: Address; readonly amount: bigint },
    options?: CallOptions
  ) => Promise<void>
  readonly dealErc20: (
    params: { readonly token: Address; readonly to: Address; readonly amount: bigint },
    options?: CallOptions
  ) => Promise<void>
  /** Sends a transaction and returns its receipt; a revert rejects with `ContractReverted` naming the deepest call. */
  readonly send: (request: SendParameters, options?: CallOptions) => Promise<SendReturnType>
  /** Runs calls as if in the next block at a chosen time, without changing anything. */
  readonly simulateAt: <const calls extends ReadonlyArray<unknown>>(
    options: SimulateAtOptions<calls>,
    callOptions?: CallOptions
  ) => Promise<SimulateAtResult<calls>>
  /** Deploys an artifact and registers its label. Counterpart: `Chain.Handle.deploy`. */
  readonly deploy: <const abi extends Abi>(
    parameters: DeployArtifactParameters<abi>,
    options?: CallOptions
  ) => Promise<DeployArtifactReturnType<abi, Client extends ViemClient ? Client : ViemClient>>
  /** Names an address (with its ABI) for traces, logs and reverts. */
  readonly label: (
    parameters: { readonly address: Address; readonly label: string; readonly abi?: Abi | undefined },
    options?: CallOptions
  ) => Promise<void>
  /** A snapshot of this chain only. Counterpart: `Chain.Handle.snapshot`. */
  readonly snapshot: (options?: CallOptions) => Promise<SnapshotValue>
  /** Reverts this chain to a snapshot; the snapshot stays usable, later ones are dropped. */
  readonly revert: (snapshot: SnapshotValue, options?: CallOptions) => Promise<void>
  /**
   * An EIP-1193 wallet for `account` on this chain that serves EIP-5792 bundles, atomically with `atomic`.
   * Counterpart: `Chain.Handle.wallet`.
   */
  readonly wallet: (account: LocalAccount, options?: DevnetWalletOptions) => Wallet
  /**
   * Deploys a Safe of `owners` (or attaches to `address`) and serves it as Safe{Wallet} does over WalletConnect.
   * Counterpart: `Chain.Handle.safeWallet`.
   */
  readonly safeWallet: (options: SafeWalletOptions, callOptions?: CallOptions) => Promise<SafeWallet>
}

/**
 * A Safe wallet of a running chain (`chain.safeWallet(options)`): `createSafeWallet`'s Safe, provider, transport and
 * client, the owners' `propose`, `confirm` and `execute`, and `use` to run calls on its client bound to a signal.
 * Counterpart: `Chain.SafeWallet`.
 *
 * **Example** (A 2-of-2 Safe that an app sends through)
 *
 * ```ts
 * const [alice, bob] = [devnet.accounts[1]!, devnet.accounts[2]!]
 * const safe = await devnet.l1.safeWallet({ owners: [alice, bob], threshold: 2, autoExecute: true })
 * const { id } = await safe.client.sendCalls({ calls: [{ to: carol, value: 1n }] })
 * await safe.confirm(id as `0x${string}`, bob.address)
 * const { status } = await safe.client.waitForCallsStatus({ id })
 * // status === "success"
 * ```
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SafeWallet extends Omit<ViemSafeWallet, "propose" | "confirm" | "execute"> {
  /** Proposes a Safe transaction at the next free nonce, confirmed by the first owner. */
  readonly propose: (
    transaction: Parameters<ViemSafeWallet["propose"]>[0],
    options?: CallOptions
  ) => Promise<SafeProposal>
  /** Adds `owner`'s signature to a proposal; with `autoExecute`, executes it once it has enough. */
  readonly confirm: (safeTxHash: Hex, owner: Address, options?: CallOptions) => Promise<SafeProposal>
  /** Executes a proposal with its confirmations through `execTransaction`. */
  readonly execute: (safeTxHash: Hex, options?: CallOptions) => Promise<SafeProposal>
  /** Runs viem calls with the wallet's client bound to the call's signal. */
  readonly use: <A>(
    f: (client: ViemSafeWallet["client"], signal: AbortSignal) => PromiseLike<A>,
    options?: CallOptions
  ) => Promise<A>
}

/**
 * A wallet of a running chain (`chain.wallet(account, options)`): `createDevnetWallet`'s provider, transport and
 * client, and `use` to run calls on its client bound to a signal. Counterpart: `Chain.Wallet`.
 *
 * **Example** (Sending an atomic bundle)
 *
 * ```ts
 * const wallet = devnet.l1.wallet(devnet.accounts[1]!, { atomic: true })
 * const { id } = await wallet.client.sendCalls({ calls: [{ to: alice, value: 1n }, { to: bob, value: 2n }] })
 * const { status } = await wallet.client.waitForCallsStatus({ id })
 * // status === "success"
 * ```
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Wallet extends DevnetWallet {
  /** Runs viem calls with the wallet's client bound to the call's signal. */
  readonly use: <A>(
    f: (client: DevnetWallet["client"], signal: AbortSignal) => PromiseLike<A>,
    options?: CallOptions
  ) => Promise<A>
}

/**
 * A snapshot that reverts when disposed: `await using isolation = await devnet.isolate()`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Isolation extends AsyncDisposable {
  readonly snapshot: SnapshotValue
  /** Reverts to the snapshot now; disposing reverts again. */
  readonly revert: (options?: CallOptions) => Promise<void>
}

/**
 * The Tempo verbs of a Tempo chain's handle, `devnet.<chain>.tempo`. Counterparts: the `Tempo` module of
 * `devnet/effect`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface TempoHandle {
  /** Adds to an address's fee-token balance without a transaction, and returns the token and the new balance. */
  readonly fundFeeToken: (
    parameters: { readonly to: Address; readonly amount: bigint; readonly token?: Address | undefined },
    options?: CallOptions
  ) => Promise<{ readonly token: Address; readonly balance: bigint }>
  /** Sets an address's fee-token balance exactly, without a transaction. */
  readonly setFeeTokenBalance: (
    parameters: { readonly address: Address; readonly amount: bigint; readonly token?: Address | undefined },
    options?: CallOptions
  ) => Promise<void>
  /** Sets the token an account pays fees in, without a transaction. */
  readonly setFeeToken: (
    parameters: { readonly account: Address; readonly token: Address },
    options?: CallOptions
  ) => Promise<void>
  /** Sets the token a validator receives fees in, without a transaction. */
  readonly setValidatorFeeToken: (
    parameters: { readonly validator: Address; readonly token: Address },
    options?: CallOptions
  ) => Promise<void>
  /** Mints fee AMM liquidity for a pair of user and validator fee tokens, without a transaction. */
  readonly setFeeAmmLiquidity: (
    parameters: { readonly userToken: Address; readonly validatorToken: Address; readonly amount: bigint },
    options?: CallOptions
  ) => Promise<void>
  /** Creates a TIP-20 token without a transaction and returns its address. */
  readonly createToken: (parameters: Tempo.CreateTokenParameters, options?: CallOptions) => Promise<Address>
  /** Returns the finalization certificate of a block height, or of the latest certified block. */
  readonly getFinalization: (
    parameters?: { readonly height?: bigint | undefined },
    options?: CallOptions
  ) => Promise<Tempo.CertifiedBlock>
  /** Classifies a raw transaction into Tempo's payment or general lane. */
  readonly classifyTransaction: (
    parameters: { readonly serializedTransaction: Hex },
    options?: CallOptions
  ) => Promise<Tempo.TransactionClassification>
  readonly consensusIdentity: (options?: CallOptions) => Promise<Tempo.ConsensusIdentity>
  /** Schedules a new development consensus identity and returns it. */
  readonly rotateConsensusIdentity: (options?: CallOptions) => Promise<Tempo.ConsensusIdentity>
  /** The account that sponsors the client's transactions, if one is set. */
  readonly feePayer: (options?: CallOptions) => Promise<LocalAccount | undefined>
  /**
   * Sponsors the client's transactions with `account` until the result is disposed (`await using`), then restores
   * the previous sponsor; `null` sends unsponsored meanwhile.
   */
  readonly withFeePayer: (
    account: LocalAccount | null,
    options?: CallOptions
  ) => Promise<Tempo.SponsorChange & AsyncDisposable>
}
