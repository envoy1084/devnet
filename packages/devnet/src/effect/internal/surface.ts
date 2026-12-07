import type * as Effect from "effect/Effect"
import type * as Types from "effect/Types"
import type { Account, Address } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"
import type { base, mainnet } from "viem/chains"
import type { tempoLocalnet } from "viem/tempo/chains"

import type { LocalChain } from "../../viem/chain.ts"
import type { ClientFor } from "../../viem/client.ts"
import type { TransportHandle } from "../../viem/transport.ts"
import type * as Chain from "../Chain.ts"
import type { DevnetError } from "../DevnetError.ts"
import type { ChainConfig, FamilyName, OpFamily } from "./chainConfig.ts"
import type { Devnet } from "./declaration.ts"
import type {
  AnyModule,
  AnyProcessModule,
  AnySetupModule,
  ApiOf,
  ApplyContribution,
  ContributionOf,
  DataOf,
  Effectify,
  ModuleChainsOf,
  NameOf,
  OptionsOf,
  ProcessRequirementsOf,
  Promisify,
  Rehydrate,
  SetupErrorOf,
  SetupRequirementsOf
} from "./moduleTypes.ts"
import type { DevnetTypeError } from "./typeError.ts"

/** @since 0.0.1 */
export type IdOf<D> = D extends Devnet<infer Id, any, any> ? Id : never

/** @since 0.0.1 */
export type ChainsOf<D> = D extends Devnet<string, infer C, any> ? C : never

/** @since 0.0.1 */
export type ModulesOf<D> = D extends Devnet<string, any, infer M> ? M : never

/** @since 0.0.1 */
export type ChainNames<D> = keyof ChainsOf<D> & string

/** @since 0.0.1 */
export type FamilyOf<D, K extends string> = ChainsOf<D>[K] extends ChainConfig<infer F> ? F : FamilyName

/** @since 0.0.1 */
export type ChainIdOf<D, K extends string> = ChainsOf<D>[K] extends ChainConfig<FamilyName, infer Id> ? Id : number

type ParentsOfOpChains<Cs> = {
  [J in keyof Cs]: Cs[J] extends ChainConfig<OpFamily, number, infer P extends string> ? P : never
}[keyof Cs]

/** @since 0.0.1 */
export type IsParent<D, K extends string> = K extends ParentsOfOpChains<ChainsOf<D>> ? true : false

type TemplateFor<F> = F extends OpFamily ? typeof base : F extends "tempo" ? typeof tempoLocalnet : typeof mainnet

/** @since 0.0.1 */
export type ViemChainOf<D, K extends string> = LocalChain<TemplateFor<FamilyOf<D, K>>, ChainIdOf<D, K>>

/**
 * The client of chain `K`: the real client type of its family, on its local chain, signing with a dev account.
 *
 * @since 0.0.1
 */
export type ClientOf<D, K extends string> = ClientFor<
  FamilyOf<D, K>,
  IsParent<D, K>,
  ViemChainOf<D, K>,
  PrivateKeyAccount
>

/** @since 0.0.1 */
export type ModulesOn<D, K extends string> = ModulesOf<D> extends infer M
  ? M extends AnyModule ? K extends ModuleChainsOf<M> ? M : never : never
  : never

/** @since 0.0.1 */
export type SetupModulesOn<D, K extends string> = Extract<ModulesOn<D, K>, { readonly _tag: "SetupModule" }>

/** @since 0.0.1 */
export type ProcessModulesOn<D, K extends string> = Extract<ModulesOn<D, K>, { readonly _tag: "ProcessModule" }>

type ContractEntries<M> = M extends AnySetupModule
  ? DataOf<M> extends { readonly contracts: infer C } ?
    { [L in keyof C & string]: readonly [L, C[L]] }[keyof C & string]
  : never
  : never

/**
 * Every `ContractRef` under a module's `data.contracts` on chain `K`, keyed by label and rehydrated.
 *
 * @since 0.0.1
 */
export type ContractsOf<D, K extends string> = {
  readonly [E in ContractEntries<SetupModulesOn<D, K>> as E[0]]: Rehydrate<E[1]>
}

/** @since 0.0.1 */
export type Mode = "promise" | "effect"

type SetupSurface<D, K extends string, M extends Mode> = {
  readonly [S in SetupModulesOn<D, K> as NameOf<S>]:
    & Rehydrate<DataOf<S>>
    & (M extends "promise" ? Promisify<ApiOf<S>> : Effectify<ApiOf<S>>)
}

type ProcessSurface<D, K extends string, M extends Mode> = Types.UnionToIntersection<
  ProcessModulesOn<D, K> extends infer P
    ? P extends AnyProcessModule ? ApplyContribution<ContributionOf<P>, IdOf<D>, K, FamilyOf<D, K>, OptionsOf<P>>[M]
    : never
    : never
>

/** @since 0.0.1 */
export type ChainSurface<D, K extends string, M extends Mode = "promise"> =
  & SetupSurface<D, K, M>
  & ProcessSurface<D, K, M>

/** @since 0.0.1 */
export interface ChainHandle<D, K extends string> {
  readonly name: K
  readonly chainId: ChainIdOf<D, K>
  readonly family: FamilyOf<D, K>
  readonly client: ClientOf<D, K>
  readonly chain: ViemChainOf<D, K>
  readonly transport: TransportHandle
  readonly rpcUrl: string
  readonly wsUrl: string
  readonly contracts: ContractsOf<D, K>
  readonly use: <A>(
    f: (client: ClientOf<D, K>, signal: AbortSignal) => PromiseLike<A>,
    options?: { readonly signal?: AbortSignal | undefined }
  ) => Promise<A>
  readonly mine: (
    params?: { readonly blocks?: number | undefined; readonly interval?: number | undefined }
  ) => Promise<void>
  readonly setBalance: (params: { readonly address: Address; readonly value: bigint }) => Promise<void>
}

/**
 * The Effect service of chain `K`: the running handle, with the chain's literal id, family, client and contracts.
 *
 * @since 0.0.1
 */
export type ChainService<D, K extends string> = Chain.Handle<K, ClientOf<D, K>> & {
  readonly chainId: ChainIdOf<D, K>
  readonly family: FamilyOf<D, K>
  readonly chain: ViemChainOf<D, K>
  readonly contracts: ContractsOf<D, K>
}

/** @since 0.0.1 */
export type PromiseChain<D, K extends string> = ChainHandle<D, K> & ChainSurface<D, K, "promise">

/** @since 0.0.1 */
export type EffectChain<D, K extends string> = ChainService<D, K> & ChainSurface<D, K, "effect">

/** @since 0.0.1 */
export interface Snapshot {
  readonly id: string
}

/** @since 0.0.1 */
export interface CoreMembers {
  readonly accounts: ReadonlyArray<Account>
  readonly snapshot: () => Promise<Snapshot>
  readonly revert: (snapshot: Snapshot) => Promise<void>
  readonly reset: () => Promise<void>
  readonly isolate: () => Promise<AsyncDisposable>
  readonly clock: {
    readonly now: (chain?: string) => Promise<bigint>
    readonly advance: (by: string) => Promise<void>
  }
  readonly stop: () => Promise<void>
  readonly [Symbol.asyncDispose]: () => Promise<void>
}

/**
 * The Promise handle of a started devnet: chains at the top level and in `chains`, plus devnet members.
 *
 * @since 0.0.1
 */
export type DevnetHandle<D> =
  & { readonly [K in ChainNames<D>]: PromiseChain<D, K> }
  & { readonly chains: { readonly [K in ChainNames<D>]: PromiseChain<D, K> } }
  & CoreMembers

/** @since 0.0.1 */
export interface ChainServiceId<out Id extends string, out K extends string> {
  readonly "~devnet/Chain/Service": { readonly devnet: Id; readonly chain: K }
}

/** @since 0.0.1 */
export interface ModuleServiceId<out Id extends string, out K extends string, out M extends string> {
  readonly "~devnet/Module/Service": { readonly devnet: Id; readonly chain: K; readonly module: M }
}

/** @since 0.0.1 */
export type ModuleNamesOn<D, K extends string> = NameOf<SetupModulesOn<D, K>>

/** @since 0.0.1 */
export type EffectModuleOutput<D, K extends string, M extends string> = Extract<
  SetupModulesOn<D, K>,
  { readonly name: M }
> extends infer S ? Rehydrate<DataOf<S>> & Effectify<ApiOf<S>> : never

/** @since 0.0.1 */
export type Requirements<D> = SetupRequirementsOf<ModulesOf<D>>

/** @since 0.0.1 */
export type SetupErrors<D> = SetupErrorOf<ModulesOf<D>>

type Differs<Path extends string> = DevnetTypeError<`parity: member "${Path}" differs`>

type ParityMembers<E, P, Prefix extends string> = {
  [K in Exclude<keyof P, "use"> & string]: K extends keyof E ? MemberParity<E[K], P[K], `${Prefix}${K}`>
    : DevnetTypeError<`parity: member "${Prefix}${K}" is missing`>
}[Exclude<keyof P, "use"> & string]

type MemberParity<E, P, Path extends string> = Same<E, P> extends true ? never : Mirrored<E, P, Path>

type Same<A, B> = [A] extends [B] ? [B] extends [A] ? true : false : false

/**
 * The Effect mirror of a Promise verb resolving to `X`: the same success type, compared exactly so that
 * `void` does not absorb it, `DevnetError`, and no requirements.
 */
type MirrorsEffect<E, X> = E extends Effect.Effect<infer Y, infer Err, infer R>
  ? Same<Y, X> extends true ? Same<Err, DevnetError> extends true ? [R] extends [never] ? true : false : false : false
  : false

type Mirrored<E, P, Path extends string> = P extends (...args: infer A) => Promise<infer X>
  ? E extends (...args: infer B) => infer Y ? Same<A, B> extends true ? MirrorsEffect<Y, X> extends true ? never
      : Differs<Path>
    : Differs<Path>
  : A extends readonly [] ? MirrorsEffect<E, X> extends true ? never : Differs<Path>
  : Differs<Path>
  : P extends (...args: ReadonlyArray<never>) => unknown ? Differs<Path>
  : P extends object ? E extends object ? ParityMembers<E, P, `${Path}.`> : Differs<Path>
  : Differs<Path>

/**
 * `true` when the Effect surface `E` mirrors the Promise surface `P`, recursively: identical data members,
 * and each Promise verb matched by an Effect verb with the same parameters and success type, or, for a
 * verb without parameters, by an `Effect` field. `use` is excluded because it is generic and checked by
 * its own tests. Otherwise a union of `DevnetTypeError`s naming each member path that differs.
 *
 * @since 0.0.1
 */
export type Parity<E, P> = [ParityMembers<E, P, "">] extends [never] ? true : ParityMembers<E, P, "">

/** @since 0.0.1 */
export interface DevnetServiceId<out Id extends string> {
  readonly "~devnet/Devnet/Service": { readonly devnet: Id }
}

/** @since 0.0.1 */
export interface IsolationServiceId<out Id extends string> {
  readonly "~devnet/Isolation/Service": { readonly devnet: Id }
}

type ProcessServicesOn<D, K extends string> = ProcessModulesOn<D, K> extends infer P
  ? P extends AnyProcessModule
    ? ApplyContribution<ContributionOf<P>, IdOf<D>, K, FamilyOf<D, K>, OptionsOf<P>>["services"] extends infer S
      ? unknown extends S ? never : S
    : never
  : never
  : never

/**
 * Every service `Devnet.layer` provides: the devnet, its isolation registry, each chain, and what process modules
 * contribute.
 *
 * @since 0.0.1
 */
export type Services<D> =
  | DevnetServiceId<IdOf<D>>
  | IsolationServiceId<IdOf<D>>
  | { readonly [K in ChainNames<D>]: ChainServiceId<IdOf<D>, K> | ProcessServicesOn<D, K> }[ChainNames<D>]

/** @since 0.0.1 */
export type ProcessRequirements<D> = ProcessRequirementsOf<ModulesOf<D>>
