import type * as DateTime from "effect/DateTime"
import type * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import type * as Types from "effect/Types"
import type { Abi, ChainContract } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"
import type { base, mainnet } from "viem/chains"
import type { tempoLocalnet } from "viem/tempo/chains"

import type * as PromiseTypes from "../../promise/types.ts"
import type { LocalChain } from "../../viem/chain.ts"
import type { ClientFor } from "../../viem/client.ts"
import type * as Chain from "../Chain.ts"
import type * as ContractRefModule from "../ContractRef.ts"
import type { Devnet } from "../Devnet.ts"
import type { DevnetError } from "../DevnetError.ts"
import type * as Logs from "../Logs.ts"
import type * as Tempo from "../Tempo.ts"
import type { DeriveOptions } from "./accounts.ts"
import type { ChainClock, Span } from "./chainClock.ts"
import type { ChainConfig, FamilyName, OpFamily } from "./chainConfig.ts"
import type { Manifest } from "./manifest.ts"
import type {
  AnyModule,
  AnyProcessModule,
  AnySetupModule,
  ApplyContribution,
  ContributionOf,
  DataOf,
  Mode as ModuleMode,
  ModuleChainsOf,
  NameOf,
  OptionsOf,
  Output,
  ProcessRequirementsOf,
  Rehydrate,
  SetupContributionOf,
  SetupErrorOf,
  SetupRequirementsOf
} from "./moduleTypes.ts"
import type { SnapshotValue } from "./snapshotStore.ts"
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

type ParentOf<D, K extends string> = ChainsOf<D>[K] extends ChainConfig<FamilyName, number, infer P> ? P : undefined

// The L1 contracts the chain handle adds to an OP chain with a parent, keyed by the parent's id as viem's OP Stack
// actions (`depositTransaction`, `proveWithdrawal`) read them from `targetChain`.
type L1ContractsOf<D, K extends string> = FamilyOf<D, K> extends OpFamily
  ? ParentOf<D, K> extends infer P extends string ? {
      readonly contracts: {
        readonly portal: { readonly [_ in ChainIdOf<D, P>]: ChainContract }
        readonly l1StandardBridge: { readonly [_ in ChainIdOf<D, P>]: ChainContract }
        readonly disputeGameFactory: { readonly [_ in ChainIdOf<D, P>]: ChainContract }
      }
    }
  : unknown
  : unknown

/** @since 0.0.1 */
export type ViemChainOf<D, K extends string> =
  & LocalChain<TemplateFor<FamilyOf<D, K>>, ChainIdOf<D, K>>
  & L1ContractsOf<D, K>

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

type ContractEntries<M> = M extends AnySetupModule ? ContractRefModule.In<DataOf<M>> : never

type LabelOf<R> = R extends ContractRefModule.ContractRef<Abi, infer L> ? string extends L ? never : L : never

/**
 * Every labelled `ContractRef` in the data of chain `K`'s setup modules, keyed by label and rehydrated.
 *
 * @since 0.0.1
 */
export type ContractsOf<D, K extends string> = {
  readonly [R in ContractEntries<SetupModulesOn<D, K>> as LabelOf<R>]: Rehydrate<R>
}

/** @since 0.0.1 */
export type Mode = ModuleMode

type SetupSurface<D, K extends string, M extends Mode> = {
  readonly [S in SetupModulesOn<D, K> as NameOf<S>]:
    & Output<S, M>
    & ([SetupContributionOf<S>] extends [never] ? unknown
      : ApplyContribution<SetupContributionOf<S>, IdOf<D>, K, FamilyOf<D, K>, {}>[M])
}

type ProcessSurface<D, K extends string, M extends Mode> = Types.UnionToIntersection<
  ProcessModulesOn<D, K> extends infer P
    ? P extends AnyProcessModule ? ApplyContribution<ContributionOf<P>, IdOf<D>, K, FamilyOf<D, K>, OptionsOf<P>>[M]
    : never
    : never
>

/**
 * What a devnet's process modules add to the devnet handle itself (`devnet.relayer`).
 *
 * @since 0.0.1
 */
export type DevnetSurface<D, M extends Mode = "promise"> = Types.UnionToIntersection<
  Extract<ModulesOf<D>, { readonly _tag: "ProcessModule" }> extends infer P
    ? P extends AnyProcessModule ? (ContributionOf<P> & { readonly DevnetId: IdOf<D>; readonly Options: OptionsOf<P> })[
        M extends "promise" ? "devnetPromise" : "devnetEffect"
      ]
    : never
    : never
>

/** @since 0.0.1 */
export type ChainSurface<D, K extends string, M extends Mode = "promise"> =
  & SetupSurface<D, K, M>
  & ProcessSurface<D, K, M>

/**
 * The Promise handle of chain `K`: the running chain, with the chain's literal id, family, client and contracts.
 *
 * @since 0.0.1
 */
export type ChainHandle<D, K extends string> =
  & PromiseTypes.ChainHandle<K, ClientOf<D, K>>
  & {
    readonly chainId: ChainIdOf<D, K>
    readonly family: FamilyOf<D, K>
    readonly chain: ViemChainOf<D, K>
    readonly contracts: ContractsOf<D, K>
    /** This chain's clock; its moves leave the other chains where they are. Counterpart: `ChainClock`. */
    readonly clock: PromiseChainClock
  }
  & (FamilyOf<D, K> extends "tempo" ? { readonly tempo: PromiseTypes.TempoHandle } : unknown)

/**
 * The Effect service of chain `K`: the running handle, with the chain's literal id, family, client and contracts.
 *
 * @since 0.0.1
 */
export type ChainService<D, K extends string> =
  & Chain.Handle<K, ClientOf<D, K>>
  & {
    readonly chainId: ChainIdOf<D, K>
    readonly family: FamilyOf<D, K>
    readonly chain: ViemChainOf<D, K>
    readonly contracts: ContractsOf<D, K>
    /** This chain's clock; its moves leave the other chains where they are. */
    readonly clock: ChainClock
  }
  & (FamilyOf<D, K> extends "tempo" ? { readonly tempo: Tempo.Verbs } : unknown)

/** @since 0.0.1 */
export type PromiseChain<D, K extends string> = ChainHandle<D, K> & ChainSurface<D, K, "promise">

/** @since 0.0.1 */
export type EffectChain<D, K extends string> = ChainService<D, K> & ChainSurface<D, K, "effect">

/**
 * The clock of one chain on a Promise chain handle.
 *
 * @since 0.0.1
 */
export interface PromiseChainClock {
  /** The chain's latest (or pending) block timestamp, in seconds. */
  readonly now: (
    options?: PromiseTypes.CallOptions & { readonly at?: "latest" | "pending" | undefined }
  ) => Promise<bigint>
  /** Mines one block on this chain at its latest timestamp plus `by` (whole seconds), and returns it. */
  readonly advance: (
    by: Span,
    options?: PromiseTypes.CallOptions & { readonly mine?: boolean | undefined }
  ) => Promise<bigint>
  /** Mines one block on this chain at exactly `to`; rejects with `ClockBackwards` if it is past it. */
  readonly warp: (
    to: bigint | Date,
    options?: PromiseTypes.CallOptions & { readonly mine?: boolean | undefined }
  ) => Promise<void>
}

/**
 * The devnet clock of a Promise handle: chain time, moved for every chain together, or for the one `chain` names.
 *
 * @since 0.0.1
 */
export interface PromiseClock<D> {
  /** The latest (or pending) block timestamp of a chain, in seconds. Counterpart: `ChainClock.now`. */
  readonly now: (
    options?: PromiseTypes.CallOptions & {
      readonly chain?: ChainNames<D> | undefined
      readonly at?: "latest" | "pending" | undefined
    }
  ) => Promise<bigint>
  /**
   * Mines one block on every chain (or only `chain`) at the latest timestamp of those chains plus `by` (whole
   * seconds), and returns it.
   */
  readonly advance: (
    by: Span,
    options?: PromiseTypes.CallOptions & {
      readonly mine?: boolean | undefined
      readonly chain?: ChainNames<D> | undefined
    }
  ) => Promise<bigint>
  /** Mines one block on every chain (or only `chain`) at exactly `to`; rejects with `ClockBackwards` if one is past it. */
  readonly warp: (
    to: bigint | Date,
    options?: PromiseTypes.CallOptions & {
      readonly mine?: boolean | undefined
      readonly chain?: ChainNames<D> | undefined
    }
  ) => Promise<void>
  /** Reads every chain's latest timestamp again. */
  readonly sync: (options?: PromiseTypes.CallOptions) => Promise<void>
}

/**
 * The members of a running devnet's Promise handle, next to its chains.
 *
 * @since 0.0.1
 */
export interface DevnetMembers<D> extends AsyncDisposable {
  readonly id: IdOf<D>
  /** The first declared chain's dev accounts, and `derive` for a key of a test's own. */
  readonly accounts: ReadonlyArray<PrivateKeyAccount> & {
    /** Derives a key for a label and funds it (100 ether on every chain by default). Counterpart: `Accounts.derive`. */
    readonly derive: (
      label: string,
      options?: DeriveOptions<ChainNames<D>> & PromiseTypes.CallOptions
    ) => Promise<PrivateKeyAccount>
  }
  readonly clientDefaults: { readonly cacheTime: 0; readonly pollingInterval: 50 }
  /** Every node's and module's log lines, or one chain's, until the devnet stops or `signal` aborts. */
  readonly logs: (
    options?: PromiseTypes.CallOptions & { readonly chain?: ChainNames<D> | undefined }
  ) => AsyncIterable<Logs.LogLine>
  /** Describes the devnet for another process. Counterpart: `Devnet.describe`. */
  readonly manifest: (options?: PromiseTypes.CallOptions) => Promise<Manifest>
  readonly status: (options?: PromiseTypes.CallOptions) => Promise<{ readonly [K in ChainNames<D>]: Chain.Status }>
  /** Restarts one chain, or every chain in declaration order. */
  readonly restart: (
    options?: PromiseTypes.CallOptions & { readonly chain?: ChainNames<D> | undefined }
  ) => Promise<void>
  /** A snapshot of every chain and isolation participant. Counterpart: `Snapshot.take`. */
  readonly snapshot: (options?: PromiseTypes.CallOptions) => Promise<SnapshotValue>
  /** Reverts to a snapshot; the snapshot stays usable, later ones are dropped. */
  readonly revert: (snapshot: SnapshotValue, options?: PromiseTypes.CallOptions) => Promise<void>
  /** Reverts to the baseline taken when the devnet became ready. Counterpart: `Snapshot.reset`. */
  readonly reset: (options?: PromiseTypes.CallOptions) => Promise<void>
  /** The clock every chain shares. */
  readonly clock: PromiseClock<D>
  /** A snapshot that reverts when disposed (`await using`). Counterpart: `Snapshot.scoped`. */
  readonly isolate: (options?: PromiseTypes.CallOptions) => Promise<PromiseTypes.Isolation>
  /**
   * Stops every process of the devnet; every call returns the same promise. Iterators end, clients refuse further
   * requests, and later calls reject with `Disposed`. `await using` calls it.
   */
  readonly stop: () => Promise<void>
}

/**
 * The Promise handle of a started devnet: chains at the top level and in `chains`, plus devnet members.
 *
 * @since 0.0.1
 */
export type DevnetHandle<D> =
  & { readonly [K in ChainNames<D>]: PromiseChain<D, K> }
  & { readonly chains: { readonly [K in ChainNames<D>]: PromiseChain<D, K> } }
  & DevnetMembers<D>
  & DevnetSurface<D, "promise">

/** @since 0.0.1 */
export interface ChainServiceId<out Id extends string, out K extends string> {
  readonly "~devnet/Chain/Service": { readonly devnet: Id; readonly chain: K }
}

/**
 * The keys of the chains named `K`: one `ChainServiceId` per name, so a union of names asks for each chain's service.
 *
 * @since 0.0.1
 */
export type ChainServiceIds<Id extends string, K extends string> = { readonly [N in K]: ChainServiceId<Id, N> }[K]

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
> extends infer S ? Output<S, "effect"> : never

/** @since 0.0.1 */
export type Requirements<D> = SetupRequirementsOf<ModulesOf<D>>

/** @since 0.0.1 */
export type SetupErrors<D> = SetupErrorOf<ModulesOf<D>>

type Differs<Path extends string> = DevnetTypeError<`parity: member "${Path}" differs`>

// `use` and `simulateAt` are generic: their parity is checked on concrete calls by their own tests.
type Unchecked = "use" | "simulateAt"

type ParityMembers<E, P, Prefix extends string> = {
  [K in Exclude<keyof P, Unchecked> & string]: K extends keyof E ? MemberParity<E[K], P[K], `${Prefix}${K}`>
    : DevnetTypeError<`parity: member "${Prefix}${K}" is missing`>
}[Exclude<keyof P, Unchecked> & string]

type MemberParity<E, P, Path extends string> = Same<E, P> extends true ? never : Mirrored<E, P, Path>

type Same<A, B> = [A] extends [B] ? [B] extends [A] ? true : false : false

/**
 * The Effect mirror of a Promise verb resolving to `X`: the same success type, compared exactly so that
 * `void` does not absorb it, `DevnetError` (or no error: the Promise still rejects on abort and after stop), and no
 * requirements; or, for a Promise of an `AsyncDisposable`, a scoped
 * effect of the same value.
 */
type MirrorsEffect<E, X> = E extends Effect.Effect<infer Y, infer Err, infer R>
  ? ([Err] extends [never] ? true : Same<Err, DevnetError>) extends true ? [R] extends [never] ? SameOrMirrored<Y, X>
    : Same<R, Scope.Scope> extends true ? Same<Y & AsyncDisposable, X>
    : false
  : false
  : false

/** A value two verbs resolve to: the same, or objects whose own members are in parity (`chain.safeWallet`). */
type SameOrMirrored<Y, X> = Same<Y, X> extends true ? true
  : Y extends object ? X extends object ? [ParityMembers<Y, X, "">] extends [never] ? true : false
    : false
  : false

/** A `DateTime` parameter of an Effect verb is a `Date` in the Promise API. */
type PromiseValue<T> = T extends DateTime.DateTime ? Date : T

type PromiseParameters<B extends ReadonlyArray<unknown>> = { [I in keyof B]: PromiseValue<B[I]> }

/**
 * The Promise parameters are the Effect ones (a `DateTime` as a `Date`), or those plus a trailing
 * `options?: CallOptions`, which may also be merged into a trailing options object.
 */
type SameParameters<A, B extends ReadonlyArray<unknown>> = Same<A, PromiseParameters<B>> extends true ? true
  : Same<A, [...PromiseParameters<B>, options?: PromiseTypes.CallOptions | undefined]> extends true ? true
  : MergedOptions<A, PromiseParameters<B>>

type WithCallOptions<O> = (PromiseTypes.CallOptions & NonNullable<O>) | undefined

type MergedOptions<A, B extends ReadonlyArray<unknown>> = B extends readonly [options?: infer O]
  ? Same<A, [options?: WithCallOptions<O>]>
  : B extends readonly [infer B0, options?: infer O] ? Same<A, [B0, options?: WithCallOptions<O>]>
  : false

type OptionsOnly<A> = A extends readonly [] ? true : Same<A, [options?: PromiseTypes.CallOptions | undefined]>

type Mirrored<E, P, Path extends string> = P extends (...args: infer A) => Promise<infer X>
  ? E extends (...args: infer B) => infer Y ?
    SameParameters<A, B> extends true ? MirrorsEffect<Y, X> extends true ? never
      : Differs<Path>
    : Differs<Path>
  : OptionsOnly<A> extends true ? MirrorsEffect<E, X> extends true ? never : Differs<Path>
  : Differs<Path>
  : P extends (...args: ReadonlyArray<never>) => AsyncIterable<infer X>
    ? E extends Stream.Stream<infer Y, any, never> ? Same<Y, X> extends true ? never : Differs<Path> : Differs<Path>
  : P extends (...args: infer A) => infer X
    ? E extends (...args: infer B) => infer Y ? Same<A, B> extends true ? MemberParity<Y, X, `${Path}()`>
      : Differs<Path>
    : Differs<Path>
  : P extends object ? E extends object ? ParityMembers<E, P, `${Path}.`> : Differs<Path>
  : Differs<Path>

/**
 * `true` when the Effect surface `E` mirrors the Promise surface `P`, recursively: identical data members, each
 * Promise verb matched by an Effect verb with the same parameters (the Promise one may add a trailing
 * `options?: CallOptions` or merge it into a trailing options object, and takes a `Date` for a `DateTime`) and
 * success type, or, for a verb without other parameters, by an `Effect` field; a Promise of an `AsyncDisposable` by a
 * scoped effect; an `AsyncIterable` member by a `Stream`; a synchronous function by one with the same parameters whose
 * results are in parity (`chain.wallet`), and a verb whose success is an object in parity (`chain.safeWallet`). `use` is excluded because it is generic and checked by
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

type ProcessServicesOn<D, K extends string> = ModulesOn<D, K> extends infer P
  ? P extends AnyProcessModule
    ? ApplyContribution<ContributionOf<P>, IdOf<D>, K, FamilyOf<D, K>, OptionsOf<P>>["services"] extends infer S
      ? unknown extends S ? never : S
    : never
  : P extends AnySetupModule ? [SetupContributionOf<P>] extends [never] ? never
    : ApplyContribution<SetupContributionOf<P>, IdOf<D>, K, FamilyOf<D, K>, {}>["services"] extends infer S
      ? unknown extends S ? never : S
    : never
  : never
  : never

/**
 * Every service `Devnet.layer` provides: the devnet, its isolation registry, each chain, each setup module's outputs,
 * and what modules contribute.
 *
 * @since 0.0.1
 */
export type Services<D> =
  | DevnetServiceId<IdOf<D>>
  | IsolationServiceId<IdOf<D>>
  | {
    readonly [K in ChainNames<D>]:
      | ChainServiceId<IdOf<D>, K>
      | ProcessServicesOn<D, K>
      | (ModuleNamesOn<D, K> extends infer M ? M extends string ? ModuleServiceId<IdOf<D>, K, M> : never : never)
  }[ChainNames<D>]

/** @since 0.0.1 */
export type ProcessRequirements<D> = ProcessRequirementsOf<ModulesOf<D>>
