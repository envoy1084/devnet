/**
 * Setup modules: chain state prepared by code, once per chain, cached, and exposed to every process with types.
 *
 * `setup` runs once on each chain the module is enabled on, with a deterministic context (CREATE2 deploys, a deployer
 * of the module's own, sends serialised per sender, chain time only), and returns JSON-safe data that may hold
 * `ContractRef`s. `expose` runs in every process that uses the devnet and turns that data into helpers. The outputs
 * appear at `handle.<chain>.<module>` and, for every labelled contract, at `handle.<chain>.contracts.<label>`.
 *
 * Each module on each chain is a cached state layer: a second run starts the chain from the cached state, and
 * editing a module rebuilds it and the layers after it only.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type * as EffectContext from "effect/Context"
import * as Predicate from "effect/Predicate"
import type * as Types from "effect/Types"

import * as ModuleCache from "./internal/moduleCache.ts"
import type * as ModuleTypes from "./internal/moduleTypes.ts"
import type * as ContextTypes from "./internal/setupContextTypes.ts"
import * as Internal from "./internal/setupModule.ts"
import type * as Module from "./Module.ts"

/**
 * A setup module enabled on some chains.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SetupModule<
  out Name extends string,
  out Data,
  out Api,
  out Deps extends string,
  out Chains extends string,
  out E = never,
  out R = never,
  out C extends Module.Contribution = never
> extends Ref<Name, Data, Api> {
  readonly _tag: "SetupModule"
  readonly [ModuleTypes.SetupModuleTypeId]: {
    readonly _Deps: Types.Covariant<Deps>
    readonly _Chains: Types.Covariant<Chains>
    readonly _E: Types.Covariant<E>
    readonly _R: Types.Covariant<R>
    readonly _C: Types.Covariant<C>
  }
  /** Its global identity (`"devnet/tokens"`), kept by `as`; the name for an inline module. */
  readonly identifier: string
  readonly chains: ReadonlyArray<Chains>
  readonly dependsOn: ReadonlyArray<Ref>
  /** Part of the cache key: the package version of a reusable module, a hash of `setup` for an inline one. */
  readonly version: string
  /** Renames the module, so it can be enabled twice in a devnet, with other options or chains. */
  as<const N extends string>(name: N): SetupModule<N, Data, Api, Deps, Chains, E, R, C>
  /** Retargets the module to other chains. */
  on<const C2 extends string>(...chains: ReadonlyArray<C2>): SetupModule<Name, Data, Api, Deps, C2, E, R, C>
}

/**
 * Any setup module.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Any = ModuleTypes.AnySetupModule

/**
 * A module named in `dependsOn`: a module, or a reusable module's `ref`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Ref<out Name extends string = string, out Data = any, out Api = any> {
  readonly [ModuleTypes.ModuleRefTypeId]: {
    readonly _Name: Types.Covariant<Name>
    readonly _Data: Types.Covariant<Data>
    readonly _Api: Types.Covariant<Api>
  }
  readonly name: Name
  /** `true` for a dependency that may be missing: `ctx.modules.<name>` is then `undefined`. */
  readonly optional?: boolean | undefined
}

/**
 * A reusable setup module, from `define`: call it with options and chains to get a module.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Factory<
  Name extends string,
  Options,
  Data,
  Api,
  Deps extends string,
  E = never,
  R = never,
  C extends Module.Contribution = never
> {
  <const Chains extends string>(
    options: Options & { readonly chains: ReadonlyArray<Chains> }
  ): SetupModule<Name, Data, Api, Deps, Chains, E, R, C>
  readonly ref: Ref<Name, Data, Api>
}

/**
 * The context of an Effect `setup`: deploys, sends, chain time and recorded inputs on one chain, as effects.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Context<Modules> = ContextTypes.SetupContext<Modules>

/**
 * The context of `expose`: the chain, its client, the module's accounts and its dependencies' outputs.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ExposeContext<Modules> = ContextTypes.ExposeContext<Modules>

/**
 * A compiled contract: ABI and creation bytecode.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Artifact<abi extends ContextTypes.Artifact["abi"] = ContextTypes.Artifact["abi"]> = ContextTypes.Artifact<
  abi
>

/**
 * A value known at declaration that the module's cache key includes: an artifact, a file path, a directory, or a value.
 *
 * **Details**
 *
 * `{ directory, include }` is hashed by the relative path and contents of every file the `include` globs match (all
 * files without it), listed again on each run: adding, removing or editing a matching file rebuilds the layer.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Input = ContextTypes.Input

/**
 * The outputs of the modules in a `dependsOn` list, by name, as the Effect handle has them.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Outputs<Deps extends ReadonlyArray<Ref>> = ModuleTypes.OutputsOf<Deps, "effect">

/**
 * Declares an inline setup module whose `setup` is an effect.
 *
 * **Details**
 *
 * `setup` gets the Effect context and returns its data; failures keep their type as the `cause` of `ModuleFailed`,
 * and its requirements join the devnet layer's. `expose` gets the rehydrated data and returns helpers, which may
 * return effects or Promises: each handle gets them in its own style. Without `version`, the cache key includes
 * the text of `setup`, so editing it rebuilds the module.
 *
 * **Gotchas**
 *
 * The text of `setup` does not include the functions it calls: after editing one of those, bump `version`.
 *
 * **Example** (A module that deploys a contract)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { SetupModule } from "devnet/effect"
 *
 * const vault = SetupModule.make({
 *   name: "vault",
 *   chains: ["app"],
 *   setup: (ctx) =>
 *     Effect.map(ctx.deploy({ label: "vault", artifact: Vault }), (contract) => ({ vault: contract }))
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const make = Internal.make

/**
 * Defines a reusable setup module: a factory taking its options (decoded with `options`, at the call) and chains.
 *
 * **Details**
 *
 * `identifier` names the definition globally (`"devnet/tokens"`) and `version` is part of the cache key, so publish
 * a new version when its setup changes. `start`, when given, runs after setup in every process that starts the
 * devnet, like a process module's: the fields its instance gives each chain join the module's outputs, typed by `C`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const define = Internal.define

/**
 * Marks a dependency as optional: on a chain where it is not enabled, `ctx.modules.<name>` is `undefined`.
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const optional: <R extends Ref>(ref: R) => R & { readonly optional: true } = Internal.optional

/**
 * Checks whether a value is a setup module.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isSetupModule = (u: unknown): u is Any => Predicate.hasProperty(u, "_tag") && u._tag === "SetupModule"

/**
 * How setup modules use the cache: `"use"` reads it and builds what is missing, `"frozen"` fails on anything missing
 * or stale, `"off"` neither reads nor writes it.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type CacheMode = ModuleCache.Mode

/**
 * The cache mode of setup modules; `undefined` (the default) reads `DEVNET_CACHE`, and `"use"` when it is unset.
 *
 * **When to use**
 *
 * Use when CI restores a cache: `"frozen"` fails the run on a stale cache instead of rebuilding it under load.
 *
 * **Details**
 *
 * Each module on each chain is a layer, keyed by the previous layer, the module's identifier, name, version and
 * encoded options, its dependencies, the chain's declaration, the anvil version, and the files its setup read
 * (checked again on every run). A run starts the chain from the deepest valid layer and runs only the setups after
 * it. A fork without a pinned `blockNumber` is never cached.
 *
 * **Gotchas**
 *
 * Values recorded with `ctx.input` are part of a layer's key when it is written but cannot be checked again without
 * running setup: declare values that change between runs in the module's `inputs` instead.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const CacheMode: EffectContext.Reference<CacheMode | undefined> = ModuleCache.CacheMode

/**
 * Where setup module layers are cached; `undefined` (the default) reads `DEVNET_CACHE_DIR` (its `modules`
 * directory), then uses `.devnet/cache` in the working directory.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const CacheDirectory: EffectContext.Reference<string | undefined> = ModuleCache.CacheDirectory
