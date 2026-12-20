/**
 * Account abstraction on a devnet chain: the ERC-4337 EntryPoints v0.6–v0.9, an account catalogue (SimpleAccount,
 * Simple7702, Kernel 3.3, Safe 1.4.1 with its 4337 module, Safe7579), Kernel's factory staking and Pimlico's singleton
 * paymasters with deposits, installed once and cached.
 *
 * Every contract is deployed by replaying its public CREATE2 calldata, so it sits at its canonical address with its
 * real code. The bytecode is third-party data with its own license (GPL-3.0 for the EntryPoints, SimpleAccount and
 * Safe7579; LGPL-3.0 for Safe; MIT for Kernel and the paymasters); `THIRD_PARTY_NOTICES.md` lists each with its
 * source.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type * as Effect from "effect/Effect"
import type {
  Address,
  Chain,
  Hash,
  Hex,
  LocalAccount,
  PrivateKeyAccount,
  SignedAuthorization,
  TransactionReceipt,
  Transport
} from "viem"
import type {
  BundlerClient,
  entryPoint06Abi,
  entryPoint07Abi,
  entryPoint08Abi,
  entryPoint09Abi,
  PaymasterClient,
  SmartAccount,
  UserOperation,
  UserOperationReceipt
} from "viem/account-abstraction"

import * as Bundler from "../effect/Bundler.ts"
import type * as ContractRef from "../effect/ContractRef.ts"
import type * as DevBundler from "../effect/DevBundler.ts"
import type * as DevnetError from "../effect/DevnetError.ts"
import type { DevnetTypeError } from "../effect/internal/typeError.ts"
import type * as Module from "../effect/Module.ts"
import * as SetupModule from "../effect/SetupModule.ts"
import * as Catalogue from "./internal/aa/catalogue.ts"
import { Options } from "./internal/aa/options.ts"
import { setup } from "./internal/aa/setup.ts"
import { attach, start } from "./internal/aa/start.ts"

/**
 * An ERC-4337 EntryPoint version.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type EntryPointVersion = "0.6" | "0.7" | "0.8" | "0.9"

/**
 * An account of the catalogue. `simple` works with every EntryPoint version, `simple7702` with v0.8 and v0.9,
 * `kernel@3.3` and `safe7579` with v0.7, `safe@1.4.1` with v0.6 and v0.7.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type AccountId = "simple" | "simple7702" | "kernel@3.3" | "safe@1.4.1" | "safe7579"

/**
 * The ABI of each EntryPoint version, as viem has them.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface EntryPointAbi {
  readonly "0.6": typeof entryPoint06Abi
  readonly "0.7": typeof entryPoint07Abi
  readonly "0.8": typeof entryPoint08Abi
  readonly "0.9": typeof entryPoint09Abi
}

/**
 * Pimlico's Alto as the bundler (`aa({ bundler: alto() })`): the user's `@pimlico/alto` 0.0.21, patched for anvil as
 * it loads. See `Alto` in `devnet/effect`.
 *
 * @stability unstable
 * @category bundlers
 * @since 0.0.1
 */
export const alto: typeof Bundler.alto = Bundler.alto

/**
 * Alchemy's Rundler 0.11 as the bundler (`aa({ bundler: rundler() })`), downloaded and checksummed on first use. See
 * `Rundler` in `devnet/effect`.
 *
 * @stability unstable
 * @category bundlers
 * @since 0.0.1
 */
export const rundler: typeof Bundler.rundler = Bundler.rundler

/**
 * The EntryPoints' canonical addresses.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const entryPointAddresses = {
  "0.6": "0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789",
  "0.7": "0x0000000071727De22E5E9d8BAf0edAc6f37da032",
  "0.8": "0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108",
  "0.9": "0x433709009B8330FDa32311DF1C2AFA402eD8D009"
} as const

/**
 * The SenderCreator each EntryPoint's constructor creates.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const senderCreatorAddresses = {
  "0.6": "0x7fc98430eAEdbb6070B35B39D798725049088348",
  "0.7": "0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C",
  "0.8": "0x449ED7C3e6Fee6a97311d4b55475DF59C44AdD33",
  "0.9": "0x0A630a99Df908A81115A3022927Be82f9299987e"
} as const

/**
 * What `aa` installs on a chain: a contract for each selected EntryPoint, the address of every installed contract
 * by catalogue id (`"kernel-factory@0.3.3"`, `"entrypoint@0.7/senderCreator"`), the paymaster for each version, and
 * whether each contract was installed or already there.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Data<V extends EntryPointVersion = EntryPointVersion> {
  readonly entryPoints: {
    readonly [K in V]: ContractRef.ContractRef<EntryPointAbi[K], `entryPoint0${K extends `0.${infer N}` ? N : never}`>
  }
  readonly addresses: Readonly<Record<string, Address>>
  readonly paymasters: { readonly [K in V]?: Address }
  readonly installed: Readonly<Record<string, "installed" | "existing">>
}

/**
 * The bundler `aa` started on a chain (Effect form): its endpoint, a viem transport that answers in process, the
 * EntryPoints it serves, `flush` to make queued operations land, and a viem bundler client.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AaBundler {
  readonly kind: Bundler.Kind
  /** JSON-RPC over HTTP: `http://127.0.0.1:<port>/bundler` for the dev bundler. */
  readonly url: string
  readonly transport: Transport
  readonly entryPoints: ReadonlyArray<{ readonly version: EntryPointVersion; readonly address: Address }>
  /** Bundles every eligible queued operation now (nothing to do in `immediate` mode). */
  readonly flush: Effect.Effect<void, DevnetError.DevnetError>
  /**
   * Full ERC-7562 validation of an operation without sending it (the dev bundler only; others fail `Unsupported`):
   * see `DevBundler.validate`.
   */
  readonly validate: (
    userOperation: UserOperation,
    options: { readonly entryPoint: Address }
  ) => Effect.Effect<DevBundler.ValidationReport, DevnetError.DevnetError>
  /** Switches when the bundler bundles: each operation at once, as they arrive, or on `flush`. */
  readonly setBundling: (mode: DevBundler.Bundling) => Effect.Effect<void, DevnetError.DevnetError>
  /** Drops every queued operation and the reputation the bundler kept (`debug_bundler_clearState`). */
  readonly clear: Effect.Effect<void, DevnetError.DevnetError>
  /** The queued operations of an EntryPoint, the first served by default. */
  readonly dumpMempool: (entryPoint?: Address) => Effect.Effect<ReadonlyArray<unknown>, DevnetError.DevnetError>
  /** The bundler's ERC-7562 reputation of the entities it saw, per EntryPoint (the first served by default). */
  readonly reputation: {
    readonly dump: (
      entryPoint?: Address
    ) => Effect.Effect<ReadonlyArray<DevBundler.ReputationEntry>, DevnetError.DevnetError>
    readonly set: (
      entries: ReadonlyArray<Omit<DevBundler.ReputationEntry, "status">>,
      entryPoint?: Address
    ) => Effect.Effect<void, DevnetError.DevnetError>
  }
  /**
   * A viem bundler client on the chain's client and `transport`, polling every 50 ms. With `sponsor`, the mock
   * paymaster pays: `true` under the first policy, `{ policy }` under a named one, `{ token }` in an ERC-20 token.
   * With `bundleOnReceipt`, a missing receipt triggers a flush and another lookup. Reading a mined receipt
   * leaves queued operations alone, even when the client is reused across snapshots.
   */
  readonly client: <account extends SmartAccount | undefined = undefined>(
    options?: {
      readonly account?: account | undefined
      readonly sponsor?: Sponsor | undefined
      readonly bundleOnReceipt?: boolean | undefined
    }
  ) => BundlerClient<Transport, Chain | undefined, account>
}

/**
 * Who pays for a user operation: the account itself (`false`, the default), the mock paymaster (`true`, or under a
 * named policy), or the account in an ERC-20 token through the paymaster.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Sponsor = boolean | { readonly policy?: string | undefined } | { readonly token: Address }

/**
 * The options of each account constructor.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AccountOptions {
  /** A SimpleAccount; on the newest selected EntryPoint by default. */
  readonly simple: {
    readonly owner: LocalAccount
    readonly entryPoint?: EntryPointVersion | undefined
    readonly index?: bigint | undefined
  }
  /** An EOA delegated to Simple7702Account; on the newest of v0.8 and v0.9 selected by default. */
  readonly simple7702: { readonly owner: PrivateKeyAccount; readonly entryPoint?: "0.8" | "0.9" | undefined }
  /** Kernel 3.3 with an ECDSA owner, or (with `eip7702`) the owner's EOA delegated to Kernel. */
  readonly "kernel@3.3": {
    readonly owner: LocalAccount
    readonly eip7702?: boolean | undefined
    readonly index?: bigint | undefined
  }
  /** Safe 1.4.1 with its 4337 module. */
  readonly "safe@1.4.1": {
    readonly owners: ReadonlyArray<LocalAccount>
    readonly threshold?: bigint | undefined
    readonly entryPoint?: "0.6" | "0.7" | undefined
    readonly saltNonce?: bigint | undefined
  }
  /** Safe 1.4.1 with the Safe7579 adapter, set up through its launchpad. */
  readonly safe7579: {
    readonly owners: ReadonlyArray<LocalAccount>
    readonly threshold?: bigint | undefined
    readonly saltNonce?: bigint | undefined
  }
}

interface HelperName {
  readonly simple: "simple"
  readonly simple7702: "simple7702"
  readonly "kernel@3.3": "kernel"
  readonly "safe@1.4.1": "safe"
  readonly safe7579: "safe7579"
}

/**
 * A constructor for each selected account: `simple`, `simple7702`, `kernel`, `safe`, `safe7579`. Kernel and Safe use
 * `permissionless`, which must be installed (`PackageMissing` otherwise).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type AccountHelpers<A extends AccountId, M extends "effect" | "promise"> = {
  readonly [K in A as HelperName[K]]: M extends "effect"
    ? (options: AccountOptions[K]) => Effect.Effect<SmartAccount, DevnetError.DevnetError>
    : (options: AccountOptions[K], callOptions?: CallOptions) => Promise<SmartAccount>
}

/**
 * The options of `sendUserOperation`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SendUserOperationOptions {
  readonly account: SmartAccount
  readonly calls: ReadonlyArray<
    { readonly to: Address; readonly value?: bigint | undefined; readonly data?: Hex | undefined }
  >
  readonly sponsor?: Sponsor | undefined
  /** `"auto"` (the default) signs one when a 7702 account's owner is not delegated to its implementation yet. */
  readonly authorization?: "auto" | SignedAuthorization | undefined
  /** Resolve with a reverted operation's receipt instead of failing with `UserOperationReverted`. */
  readonly allowFailure?: boolean | undefined
  /**
   * Fixed gas limits. With `callGasLimit`, `verificationGasLimit` and `preVerificationGas` nothing is estimated, so an
   * operation whose call reverts is still sent (estimation refuses it).
   */
  readonly gas?:
    | {
      readonly callGasLimit?: bigint | undefined
      readonly verificationGasLimit?: bigint | undefined
      readonly preVerificationGas?: bigint | undefined
      readonly paymasterVerificationGasLimit?: bigint | undefined
      readonly paymasterPostOpGasLimit?: bigint | undefined
    }
    | undefined
}

/**
 * A sent user operation: its hash and its receipt.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SentUserOperation {
  readonly hash: Hash
  readonly receipt: UserOperationReceipt
}

type CallOptions = { readonly signal?: AbortSignal | undefined }

/**
 * The bundler `aa` started on a chain (Promise form).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AaBundlerPromise
  extends Omit<AaBundler, "flush" | "validate" | "setBundling" | "clear" | "dumpMempool" | "reputation">
{
  readonly flush: (options?: { readonly signal?: AbortSignal | undefined }) => Promise<void>
  readonly setBundling: (mode: DevBundler.Bundling, options?: CallOptions) => Promise<void>
  readonly clear: (options?: CallOptions) => Promise<void>
  readonly dumpMempool: (entryPoint?: Address, options?: CallOptions) => Promise<ReadonlyArray<unknown>>
  readonly reputation: {
    readonly dump: (entryPoint?: Address, options?: CallOptions) => Promise<ReadonlyArray<DevBundler.ReputationEntry>>
    readonly set: (
      entries: ReadonlyArray<Omit<DevBundler.ReputationEntry, "status">>,
      entryPoint?: Address,
      options?: CallOptions
    ) => Promise<void>
  }
  readonly validate: (
    userOperation: UserOperation,
    options: { readonly entryPoint: Address; readonly signal?: AbortSignal | undefined }
  ) => Promise<DevBundler.ValidationReport>
}

/**
 * The mock ERC-7677 paymaster `aa` serves on a chain (Effect form): its endpoint and in-process transport, the
 * singleton paymaster of each EntryPoint version, a viem paymaster client, and `setPolicy`, which lasts until the
 * devnet reverts (the end of the test).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AaPaymaster {
  /** `http://127.0.0.1:<port>/paymaster`. */
  readonly url: string
  readonly transport: Transport
  readonly addresses: Readonly<Partial<Record<EntryPointVersion, Address>>>
  readonly client: () => PaymasterClient
  /**
   * Replaces the policy with the same id, or adds one. In a test worker attached to the devnet the paymaster runs in
   * the main process, so a policy with a `sponsor` function fails with `Unsupported` there.
   */
  readonly setPolicy: (policy: Policy) => Effect.Effect<void, DevnetError.DevnetError>
}

/**
 * The mock paymaster (Promise form).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AaPaymasterPromise extends Omit<AaPaymaster, "setPolicy"> {
  readonly setPolicy: (policy: Policy, options?: { readonly signal?: AbortSignal | undefined }) => Promise<void>
}

/**
 * What `aa`'s start half adds to `devnet.<chain>.aa`, next to its setup data. `bundler` and `paymaster` follow the
 * options: `B` is `"none"` for `bundler: "none"` and `P` is `false` for `paymaster: false`, which make them
 * `undefined`; otherwise they are present.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AaContribution<
  A extends AccountId = AccountId,
  B extends "dev" | "none" = "dev" | "none",
  P extends boolean = boolean
> extends Module.Contribution {
  readonly effect: {
    /** `undefined` with `bundler: "none"`. */
    readonly bundler: B extends "none" ? undefined : AaBundler
    /** `undefined` with `paymaster: false`. */
    readonly paymaster: P extends false ? undefined : AaPaymaster
    readonly accounts: AccountHelpers<A, "effect">
    /**
     * Sends a user operation and waits for its receipt: signs the EIP-7702 authorization a 7702 account still needs,
     * flushes the bundler, and fails with `UserOperationReverted` when the call reverted (unless `allowFailure`).
     */
    readonly sendUserOperation: (
      options: SendUserOperationOptions
    ) => Effect.Effect<SentUserOperation, DevnetError.DevnetError>
    /**
     * Deploys an account with a plain transaction: a factory account by its factory call, as the EntryPoint's
     * SenderCreator makes it; a 7702 account by a delegation from devnet's relayer. `undefined` when it already is.
     */
    readonly deploy: (account: SmartAccount) => Effect.Effect<TransactionReceipt | undefined, DevnetError.DevnetError>
    /** Tops every paymaster's deposit up to its initial amount when below its threshold, in storage. */
    readonly upkeep: Effect.Effect<void, DevnetError.DevnetError>
  }
  readonly promise: {
    readonly bundler: B extends "none" ? undefined : AaBundlerPromise
    readonly paymaster: P extends false ? undefined : AaPaymasterPromise
    readonly accounts: AccountHelpers<A, "promise">
    readonly sendUserOperation: (
      options: SendUserOperationOptions,
      callOptions?: CallOptions
    ) => Promise<SentUserOperation>
    readonly deploy: (account: SmartAccount, callOptions?: CallOptions) => Promise<TransactionReceipt | undefined>
    readonly upkeep: (callOptions?: CallOptions) => Promise<void>
  }
  readonly services: never
}

/**
 * A sponsorship policy of the mock paymaster: which operations it sponsors.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Policy {
  readonly id: string
  readonly sponsor: "always" | "never" | ((request: SponsorRequest) => boolean | Promise<boolean>)
  /** Only these senders. */
  readonly senders?: ReadonlyArray<Address> | undefined
  /** At most this many sponsored operations per isolation scope (per test). */
  readonly maxOps?: number | undefined
}

/**
 * What a policy's `sponsor` function decides on.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SponsorRequest {
  readonly userOperation: Readonly<Record<string, unknown>>
  readonly entryPoint: Address
  readonly chainId: number
  readonly context: unknown
}

/**
 * The mock paymaster's options.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface PaymasterOptions {
  /** `[{ id: "devnet", sponsor: "always" }]` by default. */
  readonly policies?: ReadonlyArray<Policy> | undefined
  /** ERC-20 mode: tokens the paymaster accepts, with their price in token units per ether (18 decimals). */
  readonly erc20?:
    | {
      readonly tokens: Readonly<Record<string, { readonly address: Address; readonly exchangeRate: bigint }>>
    }
    | undefined
  /** The deposit each paymaster starts with (1,000 ether) and tops up to when below `threshold` (10 ether). */
  readonly deposit?: { readonly initial?: bigint | undefined; readonly threshold?: bigint | undefined } | undefined
  /** The window signed into `paymasterData`, in chain-time seconds (0 and 0 by default: always valid). */
  readonly validity?: { readonly validAfter?: number | undefined; readonly validUntil?: number | undefined } | undefined
  /** The `sponsor` ERC-7677 returns with stub data. */
  readonly sponsor?: { readonly name: string; readonly icon?: string | undefined } | undefined
}

/**
 * The options of `aa`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AaOptions<Chains extends string, V extends EntryPointVersion, A extends AccountId> {
  readonly chains: ReadonlyArray<Chains>
  /** All four by default. */
  readonly entryPoints?: ReadonlyArray<V> | undefined
  /** `["simple", "simple7702"]` by default. */
  readonly accounts?: ReadonlyArray<A> | undefined
  /** The mock paymaster: on by default. */
  readonly paymaster?: boolean | PaymasterOptions | undefined
  /**
   * The bundler on each chain: `"dev"` (the default, in process), `"none"`, or a declaration such as
   * `Bundler.dev({ bundling: "manual" })`.
   */
  readonly bundler?: "dev" | "none" | Bundler.Declaration | undefined
  /** Approve and stake Kernel's factory on its FactoryStaker (true by default; Kernel 3.3 needs it under ERC-7562). */
  readonly staking?: { readonly factories?: boolean | undefined } | undefined
}

interface Requires {
  readonly simple: EntryPointVersion
  readonly simple7702: "0.8" | "0.9"
  readonly "kernel@3.3": "0.7"
  readonly "safe@1.4.1": "0.6" | "0.7"
  readonly safe7579: "0.7"
}

type Unserved<V extends EntryPointVersion, A extends AccountId> = {
  readonly [K in A]: [Extract<V, Requires[K]>] extends [never] ? K : never
}[A]

type Picked<O, K extends string> = O extends { readonly [P in K]: infer X } ? X : undefined

/**
 * Whether the options `O` given to `aa` start a bundler (`"dev"`) or not (`"none"`), so `aa.bundler` is typed
 * present or `undefined`.
 *
 * @stability unstable
 * @category utility types
 * @since 0.0.1
 */
export type BundlerOf<O> = Picked<O, "bundler"> extends infer B ? B extends "none" ? "none" : "dev" : never

/**
 * Whether the options `O` given to `aa` start the mock paymaster (`true`) or not (`false`), so `aa.paymaster` is
 * typed present or `undefined`.
 *
 * @stability unstable
 * @category utility types
 * @since 0.0.1
 */
export type PaymasterOf<O> = Picked<O, "paymaster"> extends infer P ? P extends false ? false : true : never

/**
 * Rejects, at the declaration, an account none of the selected EntryPoint versions serves.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Compatible<V extends EntryPointVersion, A extends AccountId> = [Unserved<V, A>] extends [never] ? unknown
  : DevnetTypeError<`aa: "${Unserved<V, A>}" requires another EntryPoint version`>

const factory = SetupModule.define<AaContribution>()({
  name: "aa",
  identifier: "devnet/aa",
  version: "0.0.1",
  options: Options,
  setup: (ctx, options) => setup(ctx as never, options) as unknown as Effect.Effect<Data, DevnetError.DevnetError>,
  start,
  // Workers use the bundler and paymaster the main process serves, so their state is reverted with the chains.
  attach
})

/**
 * Installs account abstraction on the listed chains: the selected EntryPoints and accounts, Kernel's factory
 * staking, and a funded singleton paymaster per EntryPoint version.
 *
 * **Details**
 *
 * Contracts are deployed by replaying their public CREATE2 calldata from the module's deployer, once per chain
 * fingerprint, and cached; an address that already has code (a fork, a loaded state) is kept. A selection an account
 * cannot use throws at the declaration: `aa: "kernel@3.3" requires EntryPoint "0.7"`.
 *
 * **Example** (Account abstraction on one chain)
 *
 * ```ts
 * import { createDevnet, defineDevnet, ethereum } from "devnet"
 * import { aa } from "devnet/modules/aa"
 *
 * const Local = defineDevnet({ chains: { l1: ethereum() }, modules: [aa({ chains: ["l1"] })] })
 * await using devnet = await createDevnet(Local)
 * devnet.l1.aa.entryPoints["0.7"].address // "0x0000000071727De22E5E9d8BAf0edAc6f37da032"
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const aa: {
  <
    const Chains extends string,
    const V extends EntryPointVersion = EntryPointVersion,
    const A extends AccountId = "simple" | "simple7702",
    // The whole options again, only to type `bundler` and `paymaster`: a type parameter of its own for either would
    // lose the contextual type of a `sponsor` function inside `paymaster`.
    const O extends Pick<AaOptions<string, V, A>, "bundler" | "paymaster"> = {}
  >(
    options: AaOptions<Chains, V, A> & Compatible<NoInfer<V>, NoInfer<A>> & O
  ): SetupModule.SetupModule<
    "aa",
    Data<V>,
    {},
    never,
    Chains,
    never,
    never,
    AaContribution<A, BundlerOf<O>, PaymasterOf<O>>
  >
  readonly ref: SetupModule.Ref<"aa", Data, {}>
} = Object.assign(
  (options: AaOptions<string, EntryPointVersion, AccountId>) => {
    const problem = Catalogue.incompatibility(
      options.accounts ?? ["simple", "simple7702"],
      options.entryPoints ?? Catalogue.entryPointVersions
    )
    if (problem !== undefined) throw new Error(problem)
    return factory(options as never)
  },
  { ref: factory.ref }
) as never
