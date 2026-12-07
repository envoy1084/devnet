import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import type * as Types from "effect/Types"
import type { Abi, Account, Address, Client, GetContractReturnType, Hex, PublicClient, WalletClient } from "viem"

import type * as Chain from "../Chain.ts"
import type { DevnetError } from "../DevnetError.ts"
import type * as Isolation from "../Isolation.ts"
import type * as Logs from "../Logs.ts"
import type { Capability, FamilyName } from "./chainConfig.ts"
import type { DevnetTypeError } from "./typeError.ts"

const ContractRefTypeId = "~devnet/effect/ContractRef"
const ModuleRefTypeId = "~devnet/effect/Module/Ref"
const SetupModuleTypeId = "~devnet/effect/Module/Setup"
const ProcessModuleTypeId = "~devnet/effect/Module/Process"

/** @since 0.0.1 */
export interface ContractRef<abi extends Abi = Abi> {
  readonly [ContractRefTypeId]: typeof ContractRefTypeId
  readonly address: Address
  readonly abi: abi
  readonly label: string
  readonly chainId: number
}

/** @since 0.0.1 */
export const makeContractRef = <const abi extends Abi>(params: {
  readonly address: Address
  readonly abi: abi
  readonly label: string
  readonly chainId: number
}): ContractRef<abi> => ({ [ContractRefTypeId]: ContractRefTypeId, ...params })

/** @since 0.0.1 */
export const isContractRef = (u: unknown): u is ContractRef =>
  typeof u === "object" && u !== null && ContractRefTypeId in u

type JsonLeaf = string | number | boolean | bigint | null | undefined

type NotSerializable<Module extends string, Path extends string> = DevnetTypeError<
  `devnet: setup of module "${Module}" returns a non-serializable value at ${Path}`
>

type Opaque = Date | RegExp | Error | Promise<unknown> | Map<unknown, unknown> | Set<unknown> | WeakMap<object, unknown>

/** @since 0.0.1 */
export type Serializable<
  T,
  Module extends string = string,
  Path extends string = "data",
  Depth extends ReadonlyArray<0> = []
> = Depth["length"] extends 8 ? T
  : T extends ContractRef<Abi> ? T
  : T extends JsonLeaf ? T
  : T extends Types.Covariant<unknown> | ((...args: ReadonlyArray<never>) => unknown) ? NotSerializable<Module, Path>
  : T extends Opaque ? NotSerializable<Module, Path>
  : T extends ReadonlyArray<infer E> ? ReadonlyArray<Serializable<E, Module, `${Path}[]`, [...Depth, 0]>>
  : T extends object ? { readonly [K in keyof T]: Serializable<T[K], Module, `${Path}.${K & string}`, [...Depth, 0]> }
  : NotSerializable<Module, Path>

/** @since 0.0.1 */
export interface ContractClients {
  readonly public: PublicClient
  readonly wallet: WalletClient
}

/** @since 0.0.1 */
export type Rehydrate<T> = T extends ContractRef<infer abi> ? GetContractReturnType<abi, ContractClients, Address>
  : T extends JsonLeaf ? T
  : T extends ReadonlyArray<infer E> ? ReadonlyArray<Rehydrate<E>>
  : { readonly [K in keyof T]: Rehydrate<T[K]> }

/** @since 0.0.1 */
export interface ModuleRef<out Name extends string, out Data, out Api> {
  readonly [ModuleRefTypeId]: {
    readonly _Name: Types.Covariant<Name>
    readonly _Data: Types.Covariant<Data>
    readonly _Api: Types.Covariant<Api>
  }
  readonly name: Name
}

/** @since 0.0.1 */
export type AnyModuleRef = ModuleRef<string, any, any>

/** @since 0.0.1 */
export interface SetupModule<
  out Name extends string,
  out Data,
  out Api,
  out Deps extends string,
  out Chains extends string,
  out E,
  out R
> extends ModuleRef<Name, Data, Api> {
  readonly _tag: "SetupModule"
  readonly [SetupModuleTypeId]: {
    readonly _Deps: Types.Covariant<Deps>
    readonly _Chains: Types.Covariant<Chains>
    readonly _E: Types.Covariant<E>
    readonly _R: Types.Covariant<R>
  }
  readonly chains: ReadonlyArray<Chains>
  readonly dependsOn: ReadonlyArray<AnyModuleRef>
  readonly version: string | undefined
  /** Renames the module, so one module can be enabled twice on a chain. */
  as<const N extends string>(name: N): SetupModule<N, Data, Api, Deps, Chains, E, R>
  /** Retargets the module to other chains. */
  on<const C extends string>(...chains: ReadonlyArray<C>): SetupModule<Name, Data, Api, Deps, C, E, R>
}

/** @since 0.0.1 */
export type AnySetupModule = SetupModule<string, any, any, string, string, any, any>

/**
 * What a process module adds to its chains' handle types.
 *
 * @since 0.0.1
 */
export interface Contribution {
  readonly DevnetId: string
  readonly Chain: string
  readonly Family: FamilyName
  readonly Options: unknown
  readonly promise: unknown
  readonly effect: unknown
  readonly services: unknown
}

/**
 * What a process module records about itself on one chain, for workers that attach to the devnet: JSON-safe data
 * such as an endpoint URL.
 *
 * @since 0.0.1
 */
export type ManifestEntry = { readonly [key: string]: unknown }

/**
 * Runs an effect for a module's Promise field, under the Promise handle's rejection contract.
 *
 * @since 0.0.1
 */
export type ModuleRunner = <A, E>(
  effect: Effect.Effect<A, E>,
  options?: { readonly signal?: AbortSignal | undefined }
) => Promise<A>

/**
 * What a started process module gives the devnet.
 *
 * @since 0.0.1
 */
export interface ModuleInstance {
  /** The fields it adds to the handle of each of its chains, such as `{ sidecar: { url } }`. */
  readonly chain?: ((chain: string) => Readonly<Record<string, unknown>>) | undefined
  /** The fields it adds to each of its chains' Promise handles; `run` turns its effects into Promises. */
  readonly promise?: ((chain: string, run: ModuleRunner) => Readonly<Record<string, unknown>>) | undefined
  /** Services added to `Devnet.layer`'s output. */
  readonly services?: Context.Context<never> | undefined
  /** State to snapshot and revert with the chains. */
  readonly participants?: ReadonlyArray<Isolation.Participant> | undefined
  /** Its processes' log lines, merged into the devnet's logs. */
  readonly logs?: Stream.Stream<Logs.LogLine> | undefined
  /** What workers need to attach to it, per chain. */
  readonly manifest?: ((chain: string) => ManifestEntry) | undefined
}

/**
 * What a process module gets when it starts: its devnet's started chains, its dependencies and a directory.
 *
 * @since 0.0.1
 */
export interface ModuleRuntimeContext {
  readonly devnet: string
  /** `"attach"` in workers that use a devnet started elsewhere; `"isolated"` for a private copy of one. */
  readonly mode: "start" | "attach" | "isolated"
  /** The chains it is enabled on. */
  readonly chains: ReadonlyArray<string>
  /** A started chain of the devnet, by name. */
  readonly chain: (name: string) => Chain.Handle
  /** A started module it depends on, by name. */
  readonly dependency: (name: string) => ModuleInstance
  /** A directory of its own, removed with the devnet. */
  readonly directory: string
  readonly isolation: Isolation.Registry
}

/**
 * A module that runs a process next to the chains (a bundler, a relayer, an indexer), typed by what it contributes
 * to each chain handle (`C`), its options, the chain capabilities it needs and the services its start needs (`R`).
 *
 * @since 0.0.1
 */
export interface ProcessModule<
  out Name extends string,
  out C extends Contribution,
  out Chains extends string,
  out Options,
  out Caps extends Capability,
  out R = never
> {
  readonly _tag: "ProcessModule"
  readonly [ProcessModuleTypeId]: {
    readonly _C: Types.Covariant<C>
    readonly _Caps: Types.Covariant<Caps>
    readonly _R: Types.Covariant<R>
  }
  readonly name: Name
  /** Its identity in errors and manifests, such as `"devnet/aa"`. */
  readonly identifier: string
  readonly chains: ReadonlyArray<Chains>
  readonly options: Options
  readonly requires: ReadonlyArray<Caps>
  readonly dependsOn: ReadonlyArray<{ readonly name: string }>
  readonly start: (context: ModuleRuntimeContext) => Effect.Effect<ModuleInstance, DevnetError, Scope.Scope | R>
  readonly attach:
    | ((
      context: ModuleRuntimeContext,
      entries: Readonly<Record<string, ManifestEntry>>
    ) => Effect.Effect<ModuleInstance, DevnetError, Scope.Scope>)
    | undefined
}

/** @since 0.0.1 */
export type AnyProcessModule = ProcessModule<string, Contribution, string, any, Capability, any>

/** @since 0.0.1 */
export type ProcessRequirementsOf<M> = M extends ProcessModule<string, any, string, any, Capability, infer R> ? R
  : never

/** @since 0.0.1 */
export type AnyModule = AnySetupModule | AnyProcessModule

/** @since 0.0.1 */
export type ApplyContribution<
  C extends Contribution,
  Id extends string,
  K extends string,
  F extends FamilyName,
  Options
> = C & { readonly DevnetId: Id; readonly Chain: K; readonly Family: F; readonly Options: Options }

/** @since 0.0.1 */
export type NameOf<M> = M extends { readonly name: infer N extends string } ? N : never

/** @since 0.0.1 */
export type DataOf<M> = M extends ModuleRef<string, infer D, any> ? D : never

/** @since 0.0.1 */
export type ApiOf<M> = M extends ModuleRef<string, any, infer A> ? A : never

/** @since 0.0.1 */
export type DepsOf<M> = M extends SetupModule<string, any, any, infer D, string, any, any> ? D : never

/** @since 0.0.1 */
export type ModuleChainsOf<M> = M extends { readonly chains: ReadonlyArray<infer C extends string> } ? C : never

/** @since 0.0.1 */
export type RequiresOf<M> = M extends ProcessModule<string, any, string, any, infer Caps, any> ? Caps : never

/** @since 0.0.1 */
export type SetupErrorOf<M> = M extends SetupModule<string, any, any, string, string, infer E, any> ? E : never

/** @since 0.0.1 */
export type SetupRequirementsOf<M> = M extends SetupModule<string, any, any, string, string, any, infer R> ? R : never

/** @since 0.0.1 */
export type ContributionOf<M> = M extends ProcessModule<string, infer C, string, any, Capability, any> ? C : never

/** @since 0.0.1 */
export type OptionsOf<M> = M extends ProcessModule<string, Contribution, string, infer O, Capability, any> ? O : never

/** @since 0.0.1 */
export type Output<M> = Rehydrate<DataOf<M>> & Promisify<ApiOf<M>>

/** @since 0.0.1 */
export type OutputsOf<Deps extends ReadonlyArray<AnyModuleRef>> = {
  readonly [M in Deps[number] as NameOf<M>]: Output<M>
}

/** @since 0.0.1 */
export type Effectify<Api> = {
  readonly [K in keyof Api]: Api[K] extends (...args: infer A) => Effect.Effect<infer X, infer E, infer R>
    ? (...args: A) => Effect.Effect<X, E, R>
    : Api[K] extends (...args: infer A) => PromiseLike<infer X> ? (...args: A) => Effect.Effect<X, DevnetError>
    : Api[K]
}

/** @since 0.0.1 */
export type Promisify<Api> = {
  readonly [K in keyof Api]: Api[K] extends (...args: infer A) => Effect.Effect<infer X, any, any>
    ? (...args: A) => Promise<X>
    : Api[K]
}

/** @since 0.0.1 */
export type DeployParams<abi extends Abi> =
  & {
    readonly label: string
    readonly args?: ReadonlyArray<unknown> | undefined
    readonly salt?: Hex | undefined
  }
  & (
    | { readonly abi: abi; readonly bytecode: Hex }
    | { readonly artifact: { readonly abi: abi; readonly bytecode: Hex } }
  )

/** @since 0.0.1 */
export interface ModuleContext<Modules> {
  readonly chain: { readonly name: string; readonly chainId: number; readonly family: FamilyName }
  readonly client: Client
  readonly accounts: { readonly deployer: Account; readonly dev: ReadonlyArray<Account> }
  readonly modules: Modules
  readonly deploy: <const abi extends Abi>(params: DeployParams<abi>) => Promise<ContractRef<abi>>
  readonly at: <const abi extends Abi>(params: {
    readonly label: string
    readonly abi: abi
    readonly address: Address
  }) => ContractRef<abi>
  readonly etch: <const abi extends Abi>(params: {
    readonly label: string
    readonly abi: abi
    readonly address: Address
    readonly code: Hex
  }) => Promise<ContractRef<abi>>
  readonly send: (params: {
    readonly to: Address
    readonly data?: Hex | undefined
    readonly value?: bigint | undefined
    readonly from?: Account | Address | undefined
  }) => Promise<Hex>
  readonly mine: (params?: { readonly blocks?: number | undefined }) => Promise<void>
  readonly clock: {
    readonly now: () => Promise<bigint>
    readonly advance: (by: string) => Promise<void>
  }
  readonly signal: AbortSignal
}

/** @since 0.0.1 */
export interface ExposeContext<Modules> {
  readonly chain: { readonly name: string; readonly chainId: number; readonly family: FamilyName }
  readonly client: Client
  readonly accounts: { readonly deployer: Account; readonly dev: ReadonlyArray<Account> }
  readonly modules: Modules
}

/** @since 0.0.1 */
export type SetupResult<Data, Name extends string, E, R> =
  | PromiseLike<Data & Serializable<Data, Name>>
  | Effect.Effect<Data & Serializable<Data, Name>, E, R>

interface SetupModuleRuntime {
  readonly setup: (ctx: ModuleContext<unknown>, options: unknown) => unknown
  readonly expose: ((ctx: ExposeContext<unknown>, data: unknown, options: unknown) => unknown) | undefined
  readonly options: unknown
}

/** @since 0.0.1 */
export const module = <
  const Name extends string,
  const Chains extends string,
  const Deps extends ReadonlyArray<AnyModuleRef> = readonly [],
  Data = {},
  Api = {},
  E = never,
  R = never
>(spec: {
  readonly name: Name
  readonly version?: string | undefined
  readonly chains: ReadonlyArray<Chains>
  readonly dependsOn?: Deps | undefined
  readonly setup: (ctx: ModuleContext<OutputsOf<Deps>>) => SetupResult<Data, Name, E, R>
  readonly expose?: ((ctx: ExposeContext<OutputsOf<Deps>>, data: Rehydrate<Data>) => Api) | undefined
}): SetupModule<Name, Data, Api, NameOf<Deps[number]>, Chains, E, R> =>
  makeSetupModule(spec.name, spec.chains, spec.dependsOn ?? [], spec.version, {
    setup: spec.setup as SetupModuleRuntime["setup"],
    expose: spec.expose as SetupModuleRuntime["expose"],
    options: undefined
  })

/** @since 0.0.1 */
export interface ModuleFactory<Name extends string, Options, Data, Api, Deps extends string, E, R> {
  <const Chains extends string>(
    options: Options & { readonly chains: ReadonlyArray<Chains> }
  ): SetupModule<Name, Data, Api, Deps, Chains, E, R>
  readonly ref: ModuleRef<Name, Data, Api>
}

/** @since 0.0.1 */
export const defineModule = <
  const Name extends string,
  Options = {},
  const Deps extends ReadonlyArray<AnyModuleRef> = readonly [],
  Data = {},
  Api = {},
  E = never,
  R = never
>(spec: {
  readonly name: Name
  readonly version?: string | undefined
  readonly options?: Schema.Codec<Options, unknown> | undefined
  readonly dependsOn?: Deps | undefined
  readonly setup: (ctx: ModuleContext<OutputsOf<Deps>>, options: Options) => SetupResult<Data, Name, E, R>
  readonly expose?:
    | ((ctx: ExposeContext<OutputsOf<Deps>>, data: Rehydrate<Data>, options: Options) => Api)
    | undefined
}): ModuleFactory<Name, Options, Data, Api, NameOf<Deps[number]>, E, R> => {
  const factory = (options: Options & { readonly chains: ReadonlyArray<string> }) =>
    makeSetupModule(spec.name, options.chains, spec.dependsOn ?? [], spec.version, {
      setup: spec.setup as SetupModuleRuntime["setup"],
      expose: spec.expose as SetupModuleRuntime["expose"],
      options
    })
  return Object.assign(factory, { ref: makeRef(spec.name) }) as never
}

const makeRef = <Name extends string>(name: Name): ModuleRef<Name, never, never> =>
  ({ [ModuleRefTypeId]: { _Name: identity, _Data: identity, _Api: identity }, name }) as never

const identity = (_: never) => _

const makeSetupModule = (
  name: string,
  chains: ReadonlyArray<string>,
  dependsOn: ReadonlyArray<AnyModuleRef>,
  version: string | undefined,
  runtime: SetupModuleRuntime
): never =>
  ({
    ...makeRef(name),
    _tag: "SetupModule",
    [SetupModuleTypeId]: { _Deps: identity, _Chains: identity, _E: identity, _R: identity },
    chains,
    dependsOn,
    version,
    ...runtime,
    as: (renamed: string) => makeSetupModule(renamed, chains, dependsOn, version, runtime),
    on: (...retargeted: ReadonlyArray<string>) => makeSetupModule(name, retargeted, dependsOn, version, runtime)
  }) as never

/**
 * Defines a process module: `define<Contribution>()({ name, start, … })` returns a factory taking the module's
 * options and its chains.
 *
 * @since 0.0.1
 */
export const define =
  <C extends Contribution>() =>
  <const Name extends string, Options = {}, const Caps extends Capability = never, R = never>(spec: {
    readonly name: Name
    /** Its identity in errors and manifests; the name by default. */
    readonly identifier?: string | undefined
    readonly requires?: ReadonlyArray<Caps> | undefined
    readonly dependsOn?: ReadonlyArray<{ readonly name: string }> | undefined
    readonly start?:
      | ((
        context: ModuleRuntimeContext,
        options: Options
      ) => Effect.Effect<ModuleInstance, DevnetError, Scope.Scope | R>)
      | undefined
    readonly attach?:
      | ((
        context: ModuleRuntimeContext,
        options: Options,
        entries: Readonly<Record<string, ManifestEntry>>
      ) => Effect.Effect<ModuleInstance, DevnetError, Scope.Scope>)
      | undefined
  }) =>
  <const Chains extends string, const O extends Options>(
    options: O & { readonly chains: ReadonlyArray<Chains> }
  ): ProcessModule<Name, C, Chains, O, Caps, R> => {
    const { attach, start } = spec
    return {
      _tag: "ProcessModule",
      [ProcessModuleTypeId]: { _C: identity, _Caps: identity, _R: identity },
      name: spec.name,
      identifier: spec.identifier ?? spec.name,
      chains: options.chains,
      options,
      requires: spec.requires ?? [],
      dependsOn: spec.dependsOn ?? [],
      start: (context: ModuleRuntimeContext) => start === undefined ? Effect.succeed({}) : start(context, options),
      attach: attach === undefined
        ? undefined
        : (context: ModuleRuntimeContext, entries: Readonly<Record<string, ManifestEntry>>) =>
          attach(context, options, entries)
    } as never
  }
