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
import type { Address, Chain, Transport } from "viem"
import type {
  BundlerClient,
  entryPoint06Abi,
  entryPoint07Abi,
  entryPoint08Abi,
  entryPoint09Abi,
  PaymasterClient,
  SmartAccount
} from "viem/account-abstraction"

import type * as Bundler from "../effect/Bundler.ts"
import type * as ContractRef from "../effect/ContractRef.ts"
import type * as DevnetError from "../effect/DevnetError.ts"
import type { DevnetTypeError } from "../effect/internal/typeError.ts"
import type * as Module from "../effect/Module.ts"
import * as SetupModule from "../effect/SetupModule.ts"
import * as Catalogue from "./internal/aa/catalogue.ts"
import { Options } from "./internal/aa/options.ts"
import { setup } from "./internal/aa/setup.ts"
import { start } from "./internal/aa/start.ts"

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
   * A viem bundler client on the chain's client and `transport`, polling every 50 ms. With `sponsor`, the mock
   * paymaster pays: `true` under the first policy, `{ policy }` under a named one, `{ token }` in an ERC-20 token.
   */
  readonly client: <account extends SmartAccount | undefined = undefined>(
    options?: {
      readonly account?: account | undefined
      readonly sponsor?: boolean | { readonly policy?: string | undefined } | { readonly token: Address } | undefined
    }
  ) => BundlerClient<Transport, Chain | undefined, account>
}

/**
 * The bundler `aa` started on a chain (Promise form).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AaBundlerPromise extends Omit<AaBundler, "flush"> {
  readonly flush: (options?: { readonly signal?: AbortSignal | undefined }) => Promise<void>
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
  /** Replaces the policy with the same id, or adds one. */
  readonly setPolicy: (policy: Policy) => Effect.Effect<void>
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
 * What `aa`'s start half adds to `devnet.<chain>.aa`, next to its setup data.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AaContribution extends Module.Contribution {
  readonly effect: {
    /** `undefined` with `bundler: "none"`. */
    readonly bundler: AaBundler | undefined
    /** `undefined` with `paymaster: false`. */
    readonly paymaster: AaPaymaster | undefined
  }
  readonly promise: {
    readonly bundler: AaBundlerPromise | undefined
    readonly paymaster: AaPaymasterPromise | undefined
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
  // Workers run their own in-process bundler and server: nothing is shared but the chain.
  attach: (context, options) => start(context, options)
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
    const A extends AccountId = "simple" | "simple7702"
  >(
    options: AaOptions<Chains, V, A> & Compatible<NoInfer<V>, NoInfer<A>>
  ): SetupModule.SetupModule<"aa", Data<V>, {}, never, Chains, never, never, AaContribution>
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
