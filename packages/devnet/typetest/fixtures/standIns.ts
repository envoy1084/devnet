import type * as Effect from "effect/Effect"
import { type Account, type Address, type erc20Abi, type GetContractReturnType, type Hex, parseAbi } from "viem"
import type { entryPoint06Abi, entryPoint07Abi, entryPoint08Abi, entryPoint09Abi } from "viem/account-abstraction"

import type { Clients } from "devnet/effect/ContractRef"
import type { DevnetError } from "devnet/effect/DevnetError"
import type {
  ContractRef,
  Contribution,
  ModuleRef,
  ProcessModule,
  SetupModule
} from "devnet/effect/internal/moduleTypes"

export const multicall3Abi = parseAbi([
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)",
  "function getBlockNumber() view returns (uint256 blockNumber)"
])
export const permit2Abi = parseAbi([
  "function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)"
])
export const wethAbi = parseAbi([
  "function deposit() payable",
  "function withdraw(uint256 wad)",
  "function balanceOf(address) view returns (uint256)"
])
export const singletonFactoryAbi = parseAbi(["function deploy(bytes initCode, bytes32 salt) returns (address)"])
export const aggregatorAbi = parseAbi([
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function decimals() view returns (uint8)"
])
export const vaultAbi = parseAbi([
  "function deposit(uint256 assets) returns (uint256 shares)",
  "function totalAssets() view returns (uint256)",
  "function asset() view returns (address)"
])

type Instance<abi extends ReadonlyArray<unknown>> = GetContractReturnType<abi, Clients, Address>

export interface CanonicalData {
  readonly contracts: {
    readonly multicall3: ContractRef<typeof multicall3Abi, "multicall3">
    readonly permit2: ContractRef<typeof permit2Abi, "permit2">
    readonly weth: ContractRef<typeof wethAbi, "weth">
    readonly safeSingletonFactory: ContractRef<typeof singletonFactoryAbi, "safeSingletonFactory">
  }
}

export declare const canonical: <const Chains extends string>(options: {
  readonly chains: ReadonlyArray<Chains>
}) => SetupModule<"canonical", CanonicalData, {}, never, Chains, never, never>

export interface TokensApi<Symbols extends string> {
  readonly fund: (address: Address, amounts: { readonly [S in Symbols]?: bigint }) => Promise<void>
}

export type TokensData<Symbols extends string> = {
  readonly contracts: { readonly [S in Symbols]: ContractRef<typeof erc20Abi, S> }
}

export type TokensOutput<Symbols extends string> =
  & TokensApi<Symbols>
  & { readonly [S in Symbols]: Instance<typeof erc20Abi> }

export declare const tokens: {
  <const Chains extends string, const Tokens extends { readonly [symbol: string]: { readonly decimals: number } }>(
    options: { readonly chains: ReadonlyArray<Chains>; readonly tokens: Tokens }
  ): SetupModule<
    "tokens",
    TokensData<keyof Tokens & string>,
    TokensOutput<keyof Tokens & string>,
    never,
    Chains,
    never,
    never
  >
  readonly ref: ModuleRef<"tokens", TokensData<string>, TokensOutput<string>>
}

export interface FeedsApi<Pairs extends string> {
  readonly setPrice: (pair: Pairs, answer: bigint) => Promise<void>
  readonly touch: (pair: Pairs) => Promise<void>
  readonly stale: (pair: Pairs, ageSeconds: number) => Promise<void>
  readonly pause: (pair: Pairs) => Promise<void>
}

export declare const feeds: <
  const Chains extends string,
  const Feeds extends { readonly [pair: string]: { readonly decimals: number } }
>(options: {
  readonly chains: ReadonlyArray<Chains>
  readonly feeds: Feeds
}) => SetupModule<
  "feeds",
  { readonly contracts: { readonly [P in keyof Feeds & string]: ContractRef<typeof aggregatorAbi, P> } },
  FeedsApi<keyof Feeds & string>,
  never,
  Chains,
  never,
  never
>

export type EntryPointVersion = "0.6" | "0.7" | "0.8" | "0.9"

export interface EntryPointAbis {
  readonly "0.6": typeof entryPoint06Abi
  readonly "0.7": typeof entryPoint07Abi
  readonly "0.8": typeof entryPoint08Abi
  readonly "0.9": typeof entryPoint09Abi
}

export type BundlerKind = "dev" | "alto" | "rundler"

export interface AaOptions {
  readonly entryPoints: ReadonlyArray<EntryPointVersion>
  readonly bundler?: BundlerKind | undefined
  readonly paymaster?: false | { readonly kind: "mock" } | undefined
  readonly accounts?: ReadonlyArray<"simple" | "simple7702" | "kernel@3.3" | "safe@1.4.1"> | undefined
}

export interface BundlerHandle<K extends BundlerKind, V extends EntryPointVersion> {
  readonly kind: K
  readonly url: string
  readonly entryPoints: ReadonlyArray<V>
  readonly flush: () => Promise<void>
  readonly resync: () => Promise<void>
}

export interface BundlerService<K extends BundlerKind, V extends EntryPointVersion> {
  readonly kind: K
  readonly url: string
  readonly entryPoints: ReadonlyArray<V>
  readonly flush: Effect.Effect<void, DevnetError>
  readonly resync: Effect.Effect<void, DevnetError>
}

export interface PaymasterHandle {
  readonly url: string
  readonly address: Address
}

type BundlerKindOf<O extends AaOptions> = O["bundler"] extends BundlerKind ? O["bundler"] : "dev"

type AccountKey<A extends string> = A extends `${infer N}@${string}` ? N : A

export type AaPromise<O> = O extends AaOptions ?
    & {
      readonly entryPoints: { readonly [V in O["entryPoints"][number]]: Instance<EntryPointAbis[V]> }
      readonly bundler: BundlerHandle<BundlerKindOf<O>, O["entryPoints"][number]>
      readonly accounts: {
        readonly [A in NonNullable<O["accounts"]>[number] as AccountKey<A>]: (owner: Account) => Promise<Address>
      }
      readonly sendUserOperation: (params: {
        readonly account: Address
        readonly calls: ReadonlyArray<{ readonly to: Address; readonly data?: Hex }>
      }) => Promise<Hex>
    }
    & (O extends { readonly paymaster: { readonly kind: string } } ? { readonly paymaster: PaymasterHandle } : {})
  : never

export type AaEffect<O> = O extends AaOptions ?
    & {
      readonly entryPoints: { readonly [V in O["entryPoints"][number]]: Instance<EntryPointAbis[V]> }
      readonly bundler: BundlerService<BundlerKindOf<O>, O["entryPoints"][number]>
      readonly accounts: {
        readonly [A in NonNullable<O["accounts"]>[number] as AccountKey<A>]: (
          owner: Account
        ) => Effect.Effect<Address, DevnetError>
      }
      readonly sendUserOperation: (params: {
        readonly account: Address
        readonly calls: ReadonlyArray<{ readonly to: Address; readonly data?: Hex }>
      }) => Effect.Effect<Hex, DevnetError>
    }
    & (O extends { readonly paymaster: { readonly kind: string } } ? { readonly paymaster: PaymasterHandle } : {})
  : never

export interface BundlerServiceId<out Id extends string, out K extends string> {
  readonly "~devnet/Bundler/Service": { readonly devnet: Id; readonly chain: K }
}

type AaPromiseSurface<O> = { readonly aa: AaPromise<O> }
type AaEffectSurface<O> = { readonly aa: AaEffect<O> }

export interface AaContribution extends Contribution {
  readonly promise: AaPromiseSurface<this["Options"]>
  readonly effect: AaEffectSurface<this["Options"]>
  readonly services: BundlerServiceId<this["DevnetId"], this["Chain"]>
}

export declare const aa: <const Chains extends string, const O extends AaOptions>(
  options: O & { readonly chains: ReadonlyArray<Chains> }
) => ProcessModule<"aa", AaContribution, Chains, O, "aa">
