/**
 * Setup module constructors: inline (`module`, `SetupModule.make`) and reusable (`defineModule`,
 * `SetupModule.define`), Promise and Effect flavoured, all building one value.
 *
 * @since 0.0.1
 */
import type * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import { createHash } from "node:crypto"

import type { DevnetError } from "../DevnetError.ts"
import {
  type AnyModuleRef,
  type AnySetupModule,
  type Contribution,
  identity,
  type ManifestEntry,
  type ModuleInstance,
  type ModuleRef,
  moduleRefTypeId,
  type ModuleRuntimeContext,
  type Optional,
  type OutputsOf,
  type Rehydrate,
  type RequiredNames,
  type Serializable,
  type SetupModule,
  setupModuleTypeId,
  type SetupResult
} from "./moduleTypes.ts"
import type { ExposeContext, Input, ModuleContext, SetupContext } from "./setupContextTypes.ts"

/**
 * What the pipeline needs from a setup module besides its public fields.
 *
 * @internal
 */
export interface SetupRuntime {
  /** Which context `setup` takes: `ModuleContext` (Promises) or `SetupContext` (effects). */
  readonly flavor: "promise" | "effect"
  readonly setup: (ctx: unknown, options: unknown) => unknown
  readonly expose: ((ctx: unknown, data: unknown, options: unknown) => unknown) | undefined
  readonly start:
    | ((context: ModuleRuntimeContext, options: unknown) => Effect.Effect<ModuleInstance, DevnetError, any>)
    | undefined
  readonly attach:
    | ((
      context: ModuleRuntimeContext,
      options: unknown,
      entries: Readonly<Record<string, ManifestEntry>>
    ) => Effect.Effect<ModuleInstance, DevnetError, Scope.Scope>)
    | undefined
  /** The decoded options `setup` and `expose` receive. */
  readonly options: unknown
  /** The options in their encoded form, as the cache key hashes them. */
  readonly encodedOptions: unknown
  readonly inputs: Readonly<Record<string, Input>>
}

/**
 * The pipeline's view of a setup module.
 *
 * @internal
 */
export const runtimeOf = (module: AnySetupModule): SetupRuntime & AnySetupModule => module as never

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex")

const makeRef = <Name extends string>(name: Name, optional?: true): ModuleRef<Name, never, never> =>
  ({
    [moduleRefTypeId]: { _Name: identity, _Data: identity, _Api: identity },
    name,
    ...(optional === undefined ? {} : { optional })
  }) as never

interface Fields extends SetupRuntime {
  readonly name: string
  readonly identifier: string
  readonly chains: ReadonlyArray<string>
  readonly dependsOn: ReadonlyArray<AnyModuleRef>
  readonly version: string
}

const makeSetupModule = (fields: Fields): never =>
  ({
    ...makeRef(fields.name),
    ...fields,
    _tag: "SetupModule",
    [setupModuleTypeId]: { _Deps: identity, _Chains: identity, _E: identity, _R: identity, _C: identity },
    as: (name: string) => makeSetupModule({ ...fields, name }),
    on: (...chains: ReadonlyArray<string>) => makeSetupModule({ ...fields, chains })
  }) as never

/**
 * Marks a dependency as optional: `ctx.modules.<name>` is `undefined` on a chain where it is not enabled.
 *
 * @since 0.0.1
 */
export const optional = <Ref extends AnyModuleRef>(ref: Ref): Optional<Ref> => ({ ...ref, optional: true }) as never

const inline = (spec: {
  readonly name: string
  readonly version?: string | undefined
  readonly chains: ReadonlyArray<string>
  readonly dependsOn?: ReadonlyArray<AnyModuleRef> | undefined
  readonly inputs?: Readonly<Record<string, Input>> | undefined
  readonly setup: (...args: ReadonlyArray<never>) => unknown
  readonly expose?: ((...args: ReadonlyArray<never>) => unknown) | undefined
}, flavor: SetupRuntime["flavor"]): never =>
  makeSetupModule({
    name: spec.name,
    identifier: spec.name,
    chains: spec.chains,
    dependsOn: spec.dependsOn ?? [],
    // Editing an inline setup changes its text, so the cached state of the module is rebuilt.
    version: spec.version ?? `setup:${sha256(spec.setup.toString())}`,
    flavor,
    setup: spec.setup as SetupRuntime["setup"],
    expose: spec.expose as SetupRuntime["expose"],
    start: undefined,
    attach: undefined,
    options: undefined,
    encodedOptions: undefined,
    inputs: spec.inputs ?? {}
  })

/**
 * Declares an inline setup module whose `setup` takes the Promise context.
 *
 * @since 0.0.1
 */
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
  readonly inputs?: Readonly<Record<string, Input>> | undefined
  readonly setup: (ctx: ModuleContext<OutputsOf<Deps>>) => SetupResult<Data, Name, E, R>
  readonly expose?: ((ctx: ExposeContext<OutputsOf<Deps>>, data: Rehydrate<Data>) => Api) | undefined
}): SetupModule<Name, Data, Api, RequiredNames<Deps>, Chains, E, R> => inline(spec, "promise")

/**
 * Declares an inline setup module whose `setup` is an effect over the Effect context.
 *
 * @since 0.0.1
 */
export const make = <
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
  readonly inputs?: Readonly<Record<string, Input>> | undefined
  readonly setup: (
    ctx: SetupContext<OutputsOf<Deps, "effect">>
  ) => Effect.Effect<Data & Serializable<Data, Name>, E, R>
  readonly expose?: ((ctx: ExposeContext<OutputsOf<Deps, "effect">>, data: Rehydrate<Data>) => Api) | undefined
}): SetupModule<Name, Data, Api, RequiredNames<Deps>, Chains, E, R> => inline(spec, "effect")

/**
 * A reusable setup module: called with its options and chains, it gives a module to enable; `ref` names it in
 * `dependsOn`.
 *
 * @since 0.0.1
 */
export interface ModuleFactory<
  Name extends string,
  Options,
  Data,
  Api,
  Deps extends string,
  E,
  R,
  C extends Contribution = never
> {
  <const Chains extends string>(
    options: Options & { readonly chains: ReadonlyArray<Chains> }
  ): SetupModule<Name, Data, Api, Deps, Chains, E, R, C>
  readonly ref: ModuleRef<Name, Data, Api>
}

interface ReusableSpec {
  readonly name: string
  readonly identifier: string
  readonly version: string
  readonly options?: Schema.Codec<any, any> | undefined
  readonly dependsOn?: ReadonlyArray<AnyModuleRef> | undefined
  readonly inputs?: Readonly<Record<string, Input>> | undefined
  readonly setup: (...args: ReadonlyArray<never>) => unknown
  readonly expose?: ((...args: ReadonlyArray<never>) => unknown) | undefined
  readonly start?: SetupRuntime["start"] | undefined
  readonly attach?: SetupRuntime["attach"] | undefined
}

const reusable = (spec: ReusableSpec, flavor: SetupRuntime["flavor"]): never => {
  const factory = (input: { readonly chains: ReadonlyArray<string> }) => {
    const { chains, ...rest } = input
    // Bad options throw here, at the declaration, with the schema's issue.
    const options = spec.options === undefined ? rest : Schema.decodeSync(spec.options)(rest)
    const encodedOptions = spec.options === undefined ? rest : Schema.encodeSync(spec.options)(options)
    return makeSetupModule({
      name: spec.name,
      identifier: spec.identifier,
      chains,
      dependsOn: spec.dependsOn ?? [],
      version: spec.version,
      flavor,
      setup: spec.setup as SetupRuntime["setup"],
      expose: spec.expose as SetupRuntime["expose"],
      start: spec.start,
      attach: spec.attach,
      options,
      encodedOptions,
      inputs: spec.inputs ?? {}
    })
  }
  return Object.assign(factory, { ref: makeRef(spec.name) }) as never
}

/**
 * Defines a reusable setup module whose `setup` takes the Promise context.
 *
 * @since 0.0.1
 */
export const defineModule = <
  const Name extends string,
  Options = {},
  OptionsInput = Options,
  const Deps extends ReadonlyArray<AnyModuleRef> = readonly [],
  Data = {},
  Api = {},
  E = never,
  R = never
>(spec: {
  readonly name: Name
  readonly identifier: string
  readonly version: string
  readonly options?: Schema.Codec<Options, OptionsInput> | undefined
  readonly dependsOn?: Deps | undefined
  readonly inputs?: Readonly<Record<string, Input>> | undefined
  readonly setup: (ctx: ModuleContext<OutputsOf<Deps>>, options: Options) => SetupResult<Data, Name, E, R>
  readonly expose?:
    | ((ctx: ExposeContext<OutputsOf<Deps>>, data: Rehydrate<Data>, options: Options) => Api)
    | undefined
}): ModuleFactory<Name, OptionsInput, Data, Api, RequiredNames<Deps>, E, R> => reusable(spec, "promise")

/**
 * Defines a reusable setup module whose `setup` is an effect; `C` types the fields its optional `start` half adds to
 * each chain, which runs in every process that starts the devnet.
 *
 * @since 0.0.1
 */
export const define = <C extends Contribution = never>() =>
<
  const Name extends string,
  Options = {},
  OptionsInput = Options,
  const Deps extends ReadonlyArray<AnyModuleRef> = readonly [],
  Data = {},
  Api = {},
  E = never,
  R = never
>(spec: {
  readonly name: Name
  readonly identifier: string
  readonly version: string
  readonly options?: Schema.Codec<Options, OptionsInput> | undefined
  readonly dependsOn?: Deps | undefined
  readonly inputs?: Readonly<Record<string, Input>> | undefined
  readonly setup: (
    ctx: SetupContext<OutputsOf<Deps, "effect">>,
    options: Options
  ) => Effect.Effect<Data & Serializable<Data, Name>, E, R>
  readonly expose?:
    | ((ctx: ExposeContext<OutputsOf<Deps, "effect">>, data: Rehydrate<Data>, options: Options) => Api)
    | undefined
  /** Runs after setup in every process that starts the devnet; its `chain` fields join the module's outputs. */
  readonly start?:
    | ((context: ModuleRuntimeContext, options: Options) => Effect.Effect<ModuleInstance, DevnetError, Scope.Scope | R>)
    | undefined
  /** Builds the same instance in a worker, from the entries `start`'s instance recorded in the manifest. */
  readonly attach?:
    | ((
      context: ModuleRuntimeContext,
      options: Options,
      entries: Readonly<Record<string, ManifestEntry>>
    ) => Effect.Effect<ModuleInstance, DevnetError, Scope.Scope>)
    | undefined
}): ModuleFactory<Name, OptionsInput, Data, Api, RequiredNames<Deps>, E, R, C> =>
  reusable(spec as ReusableSpec, "effect")
