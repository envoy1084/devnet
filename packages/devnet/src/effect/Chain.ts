/**
 * The chains of a devnet: how to declare one, and the handle of one that runs.
 *
 * A declaration is pure data (`Chain.ethereum({ … })`, `Chain.opStack({ parent: "l1" })`): its family, chain id,
 * hardfork, where its state comes from and anvil's options. `Devnet.layer` starts it, and `Devnet.chain(D, name)`
 * gives its running handle.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import * as Layer from "effect/Layer"
import * as Predicate from "effect/Predicate"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import type { Abi, Address, Chain as ViemChain, Client as ViemClient, Hex, JsonRpcAccount, LocalAccount } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import type { DeployArtifactParameters, DeployArtifactReturnType } from "../viem/actions/deploy.ts"
import type { SendParameters, SendReturnType } from "../viem/actions/send.ts"
import type { SimulateAtOptions, SimulateAtResult } from "../viem/actions/simulateAt.ts"
import type { DevnetClient } from "../viem/client.ts"
import type { SafeProposal, SafeWallet as ViemSafeWallet, SafeWalletOptions } from "../viem/safeWallet.ts"
import type { TransportHandle } from "../viem/transport.ts"
import type { DevnetWallet, DevnetWalletOptions } from "../viem/wallet.ts"
import type { AnvilOptions } from "./AnvilOptions.ts"
import type * as Backend from "./Backend.ts"
import type * as DevnetError from "./DevnetError.ts"
import type * as Family from "./Family.ts"
import * as ChainConfig from "./internal/chainConfig.ts"
import { type AnyDevnet, chain as chainService } from "./internal/declaration.ts"
import { reservedModuleNames } from "./internal/reserved.ts"
import type { SnapshotValue } from "./internal/snapshotStore.ts"
import type { ChainNames, ChainServiceIds, IdOf } from "./internal/surface.ts"
import type * as Logs from "./Logs.ts"
import type * as Source from "./Source.ts"

/**
 * A chain declaration: its family, chain id, parent, hardfork, source and anvil's options.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Declaration<
  F extends ChainConfig.FamilyName = ChainConfig.FamilyName,
  Id extends number = number,
  Parent extends string | undefined = string | undefined
> {
  readonly [ChainConfig.TypeId]: typeof ChainConfig.TypeId
  readonly family: F
  /** `undefined` until the devnet assigns one, or for a fork, which keeps the upstream chain's id. */
  readonly chainId: Id | undefined
  readonly parent: Parent
  readonly definition: Family.Family.Any
  /** A hardfork of the family, an alias, or `"mainnet"`. */
  readonly hardfork: string
  readonly source: Source.Source
  readonly anvil: AnvilOptions
  /** Seconds between block timestamps, or `"wall-clock"`. */
  readonly timestampInterval: number | "wall-clock"
  /** The viem chain the client starts from. */
  readonly viemChain: ViemChain
  /** What anvil does not emulate: the family's, and a preset's own. */
  readonly caveats: ReadonlyArray<Family.Caveat>
  /** A preset anvil cannot start from genesis: the declaration needs a fork source. */
  readonly forkOnly: boolean
  /** The backend that runs the chain; none runs it on the default one. */
  readonly backend: Backend.Ref | undefined
  /** An OP Stack chain's contracts on its parent, keyed into the viem chain's `contracts` by the parent's id. */
  readonly l1Contracts: OpL1Contracts | undefined
  /** Contracts the chain's genesis already holds, added to its viem chain (such as `multicall3`). */
  readonly viemContracts: Readonly<Record<string, { readonly address: Address }>> | undefined
}

/**
 * The L1 contracts of an OP Stack chain, for viem's L1/L2 actions (`depositTransaction`, withdrawals) and the relayer.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface OpL1Contracts {
  readonly portal: Address
  readonly l1CrossDomainMessenger: Address
  readonly l1StandardBridge: Address
  readonly systemConfig: Address
  readonly disputeGameFactory: Address
  readonly anchorStateRegistry: Address
  readonly ethLockbox?: Address | undefined
}

/**
 * The options every chain declaration takes.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Options<Id extends number = number> = ChainConfig.ChainOptions<Id>

/**
 * The options of a chain that settles on a parent (OP Stack, Base).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ChildOptions<Id extends number = number, Parent extends string | undefined = string | undefined> =
  ChainConfig.ChildChainOptions<Id, Parent>

/**
 * Declares an Ethereum chain.
 *
 * **Details**
 *
 * Without a `chainId`, the chain gets the family's default (31337), or the next free id when another chain of the
 * devnet already uses it. The hardfork defaults to `"mainnet"`, the source to an empty genesis at a pinned time.
 *
 * **Example** (A fresh chain and a pinned one)
 *
 * ```ts
 * import { Chain } from "devnet/effect"
 *
 * Chain.ethereum()
 * Chain.ethereum({ chainId: 1337, hardfork: "prague" })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const ethereum = ChainConfig.ethereum

/**
 * Declares an OP Stack chain, settling on `parent`, an Ethereum chain of the same devnet.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const opStack = ChainConfig.opStack

/**
 * Declares a Base chain, settling on `parent`, an Ethereum chain of the same devnet.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const base = ChainConfig.base

/**
 * Declares a Tempo chain, run by `anvil --network tempo`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const tempo = ChainConfig.tempo

/**
 * Declares a Monad chain.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const monad = ChainConfig.monad

/**
 * Declares a Celo chain.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const celo = ChainConfig.celo

/**
 * Declares a chain of a custom family (`Family.custom`), or of Ethereum's rules with another viem chain.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const custom = ChainConfig.custom

/**
 * Declares a real chain from a preset (`Family.presets`): its chain id, pinned hardfork and viem chain. Fork-only
 * presets need a `Source.fork` source.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const preset = ChainConfig.preset

/**
 * Checks whether a value is a chain declaration.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isDeclaration: (u: unknown) => u is Declaration = ChainConfig.isChainConfig

/**
 * The names a module may not take: they are members of the chain handle, where modules put their fields.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const reservedNames: ReadonlySet<string> = new Set(reservedModuleNames)

const HandleTypeId = "~devnet/effect/Chain/Handle"

/**
 * Where a running chain is in its life.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Status =
  | { readonly _tag: "Starting" }
  | { readonly _tag: "Running" }
  | { readonly _tag: "Restarting" }
  | {
    readonly _tag: "Crashed"
    readonly exitCode: number | undefined
    readonly signal: string | undefined
    /** The last lines anvil printed. */
    readonly tail: ReadonlyArray<string>
  }
  | { readonly _tag: "Stopped" }
  /** Attached to a chain another process runs (`Devnet.layerAttach`): nothing to restart here. */
  | { readonly _tag: "Attached" }

/**
 * A running chain: its viem client, its details, and Effect verbs for the anvil operations tests use most.
 *
 * **Details**
 *
 * `client` is a real viem test client with the family's actions and `client.devnet.*`; its account is the first dev
 * account, so it can send without passing one. `use` runs viem calls as an effect: interrupting it aborts the
 * requests, and viem errors become `DevnetError` reasons. The URLs stay the same across `restart`, so the client
 * keeps working.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Handle<out Name extends string = string, out Client = DevnetClient> extends Inspectable.Inspectable {
  readonly [HandleTypeId]: typeof HandleTypeId
  readonly name: Name
  /** The identifier of the devnet the chain belongs to. */
  readonly devnet: string
  readonly chainId: number
  readonly family: ChainConfig.FamilyName
  /** The hardfork anvil runs, as its flag value (`"prague"`, `"optimism:karst"`). */
  readonly hardfork: string
  readonly parent: string | undefined
  readonly chain: ViemChain
  readonly client: Client
  /** The devnet transport's handle: the RPC log, the ABI registry, the URLs. */
  readonly transport: TransportHandle
  readonly rpcUrl: string
  readonly wsUrl: string
  /** The dev accounts, as local accounts, so sends are signed here and take the sync path. */
  readonly accounts: ReadonlyArray<PrivateKeyAccount>
  /** The node's log lines, redacted: the buffered ones, then new ones. */
  readonly logs: Stream.Stream<Logs.LogLine>
  readonly status: Effect.Effect<Status>
  /** The current status, then every change. */
  readonly statusChanges: Stream.Stream<Status>
  /** Restarts the node on the same port from its declared source. */
  readonly restart: Effect.Effect<void, DevnetError.DevnetError>
  /** Runs viem calls as an effect; see the interface's details. */
  readonly use: <A>(
    f: (client: Client, signal: AbortSignal) => PromiseLike<A>
  ) => Effect.Effect<A, DevnetError.DevnetError>
  /** Mines `blocks` blocks (1 by default), `interval` seconds apart (the chain's `timestampInterval` by default). */
  readonly mine: (
    params?: { readonly blocks?: number | undefined; readonly interval?: number | undefined }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly setBalance: (
    params: { readonly address: Address; readonly value: bigint }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  /**
   * Impersonates an address until the scope closes. With `lendEther`, its balance is topped up for the scope and set
   * back to exactly what it was afterwards.
   */
  readonly impersonate: (
    params: { readonly address: Address; readonly lendEther?: bigint | undefined }
  ) => Effect.Effect<JsonRpcAccount, DevnetError.DevnetError, Scope.Scope>
  /**
   * Funds an address without a transaction: `ether` in wei, and exact `tokens` balances (by token address) with
   * `fundErc20`'s strategies. With `mine`, mines a block afterwards.
   */
  readonly fund: (params: {
    readonly address: Address
    readonly ether?: bigint | undefined
    readonly tokens?: Readonly<Record<Address, bigint>> | undefined
    readonly mine?: boolean | undefined
  }) => Effect.Effect<void, DevnetError.DevnetError>
  /** Sets an ERC-20 allowance and checks it. */
  readonly setAllowance: (params: {
    readonly token: Address
    readonly owner: Address
    readonly spender: Address
    readonly amount: bigint
  }) => Effect.Effect<void, DevnetError.DevnetError>
  readonly dealErc20: (
    params: { readonly token: Address; readonly to: Address; readonly amount: bigint }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  /** Sends a transaction and returns its receipt; a revert fails with `ContractReverted` naming the deepest call. */
  readonly send: (request: SendParameters) => Effect.Effect<SendReturnType, DevnetError.DevnetError>
  /** Runs calls as if in the next block at a chosen time, without changing anything. */
  readonly simulateAt: <const calls extends ReadonlyArray<unknown>>(
    options: SimulateAtOptions<calls>
  ) => Effect.Effect<SimulateAtResult<calls>, DevnetError.DevnetError>
  /**
   * Deploys an artifact (linking `libraries`; through the deterministic deployer with `salt`) and registers its
   * label; the result has a viem contract instance on this chain's client.
   */
  readonly deploy: <const abi extends Abi>(
    parameters: DeployArtifactParameters<abi>
  ) => Effect.Effect<
    DeployArtifactReturnType<abi, Client extends ViemClient ? Client : ViemClient>,
    DevnetError.DevnetError
  >
  /** Names an address (with its ABI) for traces, logs and reverts. */
  readonly label: (
    parameters: { readonly address: Address; readonly label: string; readonly abi?: Abi | undefined }
  ) => Effect.Effect<void>
  /** A snapshot of this chain only. */
  readonly snapshot: Effect.Effect<SnapshotValue, DevnetError.DevnetError>
  /** Reverts to a snapshot; the snapshot stays usable, the later ones are dropped. */
  readonly revert: (snapshot: SnapshotValue) => Effect.Effect<void, DevnetError.DevnetError>
  /**
   * An EIP-1193 wallet for `account` on this chain that serves EIP-5792 bundles, atomically with `atomic`; see
   * `createDevnetWallet` in `devnet/viem`.
   */
  readonly wallet: (account: LocalAccount, options?: DevnetWalletOptions) => Wallet
  /**
   * Deploys a Safe of `owners` (or attaches to `address`) and serves it as Safe{Wallet} does over WalletConnect:
   * sends are proposals the owners confirm and execute; see `createSafeWallet` in `devnet/viem`.
   */
  readonly safeWallet: (options: SafeWalletOptions) => Effect.Effect<SafeWallet, DevnetError.DevnetError>
}

/**
 * A wallet of a running chain (`chain.wallet(account, options)`): `createDevnetWallet`'s provider, transport and
 * client, and `use` to run calls on its client as an effect.
 *
 * **Details**
 *
 * The wallet signs as its account and sends through the chain's node. `wallet_sendCalls` sends the whole bundle
 * before it answers, so viem's `waitForCallsStatus` returns at once. With `atomic`, a bundle runs inside an
 * `evm_snapshot` reverted when a call fails; `rejectAfter: n` rejects every send after the n-th with 4001.
 *
 * **Example** (Sending an atomic bundle)
 *
 * ```ts
 * import { Devnet } from "devnet/effect"
 * import { Effect } from "effect"
 *
 * const program = Effect.gen(function*() {
 *   const l1 = yield* Devnet.chain(Local, "l1")
 *   const wallet = l1.wallet(l1.accounts[1]!, { atomic: true })
 *   const status = yield* wallet.use(async (client) => {
 *     const { id } = await client.sendCalls({ calls: [{ to: alice, value: 1n }, { to: bob, value: 2n }] })
 *     return client.waitForCallsStatus({ id })
 *   })
 *   // status.status === "success"
 * })
 * ```
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Wallet extends DevnetWallet {
  /** Runs viem calls on the wallet's client as an effect, as `Handle.use` does on the chain's client. */
  readonly use: <A>(
    f: (client: DevnetWallet["client"], signal: AbortSignal) => PromiseLike<A>
  ) => Effect.Effect<A, DevnetError.DevnetError>
}

/**
 * A Safe wallet of a running chain (`chain.safeWallet(options)`): `createSafeWallet`'s Safe, provider, transport and
 * client, with the owners' side of the multisig as effects, and `use` to run calls on its client.
 *
 * **Details**
 *
 * The provider answers `eth_sendTransaction` and `wallet_sendCalls` with a proposal's `safeTxHash`, confirmed by the
 * first owner. `confirm` adds another owner's signature, and `execute` runs the proposal through `execTransaction`;
 * with `autoExecute`, a proposal runs as soon as it has the Safe's threshold. `wallet_getCallsStatus` reports 100
 * until then. The chain needs the Safe contracts: `safe({ chains, versions: ["1.4.1"] })` from `devnet/modules/safe`.
 *
 * **Example** (A 2-of-2 Safe that an app sends through)
 *
 * ```ts
 * import { Devnet } from "devnet/effect"
 * import { Effect } from "effect"
 *
 * const program = Effect.gen(function*() {
 *   const l1 = yield* Devnet.chain(Local, "l1")
 *   const [alice, bob] = [l1.accounts[1]!, l1.accounts[2]!]
 *   const safe = yield* l1.safeWallet({ owners: [alice, bob], threshold: 2, autoExecute: true })
 *   const { id } = yield* safe.use((client) => client.sendCalls({ calls: [{ to: carol, value: 1n }] }))
 *   // Pending: the app waits for the second owner.
 *   yield* safe.confirm(id as `0x${string}`, bob.address)
 *   const status = yield* safe.use((client) => client.waitForCallsStatus({ id }))
 *   // status.status === "success"
 * })
 * ```
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SafeWallet extends Omit<ViemSafeWallet, "propose" | "confirm" | "execute"> {
  /** Proposes a Safe transaction at the next free nonce, confirmed by the first owner. */
  readonly propose: (
    transaction: Parameters<ViemSafeWallet["propose"]>[0]
  ) => Effect.Effect<SafeProposal, DevnetError.DevnetError>
  /** Adds `owner`'s signature to a proposal; with `autoExecute`, executes it once it has enough. */
  readonly confirm: (safeTxHash: Hex, owner: Address) => Effect.Effect<SafeProposal, DevnetError.DevnetError>
  /** Executes a proposal with its confirmations through `execTransaction`. */
  readonly execute: (safeTxHash: Hex) => Effect.Effect<SafeProposal, DevnetError.DevnetError>
  /** Runs viem calls on the wallet's client as an effect, as `Handle.use` does on the chain's client. */
  readonly use: <A>(
    f: (client: ViemSafeWallet["client"], signal: AbortSignal) => PromiseLike<A>
  ) => Effect.Effect<A, DevnetError.DevnetError>
}

/**
 * Checks whether a value is a running chain's handle.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isHandle = (u: unknown): u is Handle => Predicate.hasProperty(u, HandleTypeId)

/**
 * The chain code runs against when it does not name one, provided with `layerCurrent`.
 *
 * @stability unstable
 * @category services
 * @since 0.0.1
 */
export class Current extends Context.Service<Current, Handle>()("devnet/Chain/Current") {}

/**
 * Provides `Current` from one chain of a running devnet.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layerCurrent = <D extends AnyDevnet, const K extends ChainNames<D>>(
  devnet: D,
  chain: K
): Layer.Layer<Current, never, ChainServiceIds<IdOf<D>, K>> =>
  Layer.effect(Current, chainService(devnet, chain) as never) as never

/** @internal */
export const handleTypeId: typeof HandleTypeId = HandleTypeId
