import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import type * as Types from "effect/Types"
import type { Abi } from "viem"

import type * as Chain from "../Chain.ts"
import type * as ContractRefModule from "../ContractRef.ts"
import type { DevnetError } from "../DevnetError.ts"
import type * as Isolation from "../Isolation.ts"
import type * as Logs from "../Logs.ts"
import type { Contribution, Module as ProcessModule } from "../Module.ts"
import type { Ref as ModuleRef, SetupModule } from "../SetupModule.ts"
import type { Capability, FamilyName } from "./chainConfig.ts"
import type { DevnetTypeError } from "./typeError.ts"

// The public interfaces, under the names the internal modules use; an alias here would leak into the declarations
// consumers emit.
export type { Contribution, ModuleRef, ProcessModule, SetupModule }

/** @since 0.0.1 */
export const ModuleRefTypeId = "~devnet/effect/Module/Ref"

/** @since 0.0.1 */
export const SetupModuleTypeId = "~devnet/effect/Module/Setup"

/** @since 0.0.1 */
export const ProcessModuleTypeId = "~devnet/effect/Module/Process"

/** @since 0.0.1 */
export type ContractRef<abi extends Abi = Abi, label extends string = string> = ContractRefModule.ContractRef<
  abi,
  label
>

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
  : T extends ContractRef<Abi, string> ? T
  : T extends JsonLeaf ? T
  : T extends Types.Covariant<unknown> | ((...args: ReadonlyArray<never>) => unknown) ? NotSerializable<Module, Path>
  : T extends Opaque ? NotSerializable<Module, Path>
  : T extends ReadonlyArray<infer E> ? ReadonlyArray<Serializable<E, Module, `${Path}[]`, [...Depth, 0]>>
  : T extends object ? { readonly [K in keyof T]: Serializable<T[K], Module, `${Path}.${K & string}`, [...Depth, 0]> }
  : NotSerializable<Module, Path>

/** @since 0.0.1 */
export type Rehydrate<T> = ContractRefModule.Rehydrated<T>

/** @since 0.0.1 */
export type AnyModuleRef = ModuleRef<string, any, any>

/**
 * A dependency that may be missing on a chain.
 *
 * @since 0.0.1
 */
export type Optional<Ref extends AnyModuleRef> = Ref & { readonly optional: true }

/** @since 0.0.1 */
export type AnySetupModule = SetupModule<string, any, any, string, string, any, any, any>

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
  /** Members it adds to the devnet's Effect handle itself, under a reserved name such as `relayer`. */
  readonly devnet?: (() => Readonly<Record<string, unknown>>) | undefined
  /** Members it adds to the devnet's Promise handle itself; `run` turns its effects into Promises. */
  readonly promiseDevnet?: ((run: ModuleRunner) => Readonly<Record<string, unknown>>) | undefined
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
  /** The outputs of a setup module on one of its chains, as the Effect handle has them. */
  readonly outputs: (module: string, chain: string) => unknown
  /** A directory of its own, removed with the devnet. */
  readonly directory: string
  readonly isolation: Isolation.Registry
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

/**
 * The names of the dependencies a module requires: optional ones are left out.
 *
 * @since 0.0.1
 */
export type RequiredNames<Deps extends ReadonlyArray<AnyModuleRef>> = NameOf<
  Exclude<Deps[number], { readonly optional: true }>
>

/**
 * The labels of every contract reference in a module's data, when they are literal.
 *
 * @since 0.0.1
 */
export type LabelsOf<M> = ContractRefModule.In<DataOf<M>> extends infer R
  ? R extends ContractRef<Abi, infer L> ? string extends L ? never : L : never
  : never

/** @since 0.0.1 */
export type DataOf<M> = M extends ModuleRef<string, infer D, any> ? D : never

/** @since 0.0.1 */
export type ApiOf<M> = M extends ModuleRef<string, any, infer A> ? A : never

/** @since 0.0.1 */
export type DepsOf<M> = M extends SetupModule<string, any, any, infer D, string, any, any, any> ? D : never

/** @since 0.0.1 */
export type ModuleChainsOf<M> = M extends { readonly chains: ReadonlyArray<infer C extends string> } ? C : never

/** @since 0.0.1 */
export type RequiresOf<M> = M extends ProcessModule<string, any, string, any, infer Caps, any> ? Caps : never

/** @since 0.0.1 */
export type SetupErrorOf<M> = M extends SetupModule<string, any, any, string, string, infer E, any, any> ? E : never

/** @since 0.0.1 */
export type SetupRequirementsOf<M> = M extends SetupModule<string, any, any, string, string, any, infer R, any> ? R
  : never

/** @since 0.0.1 */
export type SetupContributionOf<M> = M extends SetupModule<string, any, any, string, string, any, any, infer C> ? C
  : never

/** @since 0.0.1 */
export type ContributionOf<M> = M extends ProcessModule<string, infer C, string, any, Capability, any> ? C : never

/** @since 0.0.1 */
export type OptionsOf<M> = M extends ProcessModule<string, Contribution, string, infer O, Capability, any> ? O : never

/**
 * A module's helpers on the Effect handle: a helper returning an effect keeps it, one returning a Promise returns an
 * effect instead (a rejection becomes a `DevnetError`), and one returning a plain value, such as a selector, stays
 * as it is.
 *
 * @since 0.0.1
 */
export type Effectify<Api> = {
  readonly [K in keyof Api]: Api[K] extends (...args: infer A) => Effect.Effect<infer X, infer E, infer R>
    ? (...args: A) => Effect.Effect<X, E, R>
    : Api[K] extends (...args: infer A) => PromiseLike<infer X> ? (...args: A) => Effect.Effect<X, DevnetError>
    : Api[K]
}

/**
 * A module's helpers on the Promise handle: a helper returning an effect returns a Promise instead; the others stay as
 * they are.
 *
 * @since 0.0.1
 */
export type Promisify<Api> = {
  readonly [K in keyof Api]: Api[K] extends (...args: infer A) => Effect.Effect<infer X, any, any>
    ? (...args: A) => Promise<X>
    : Api[K]
}

/** @since 0.0.1 */
export type Mode = "promise" | "effect"

/**
 * A module's outputs on one chain: its rehydrated data and its helpers, as Promises or as effects.
 *
 * @since 0.0.1
 */
export type Output<M, Surface extends Mode = "promise"> =
  & Rehydrate<DataOf<M>>
  & (Surface extends "promise" ? Promisify<ApiOf<M>> : Effectify<ApiOf<M>>)

/**
 * The outputs of a module's dependencies, by name; an optional dependency may be `undefined`.
 *
 * @since 0.0.1
 */
export type OutputsOf<Deps extends ReadonlyArray<AnyModuleRef>, Surface extends Mode = "promise"> = {
  readonly [M in Deps[number] as NameOf<M>]: M extends { readonly optional: true } ? Output<M, Surface> | undefined
    : Output<M, Surface>
}

/** @since 0.0.1 */
export type SetupResult<Data, Name extends string, E, R> =
  | PromiseLike<Data & Serializable<Data, Name>>
  | Effect.Effect<Data & Serializable<Data, Name>, E, R>

/** @internal */
export const identity = (_: never) => _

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
