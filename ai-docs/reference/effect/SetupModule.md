# devnet/effect/SetupModule

Setup modules: chain state prepared by code, once per chain, cached, and exposed to every process with types.

`setup` runs once on each chain the module is enabled on, with a deterministic context (CREATE2 deploys, a deployer
of the module's own, sends serialised per sender, chain time only), and returns JSON-safe data that may hold
`ContractRef`s. `expose` runs in every process that uses the devnet and turns that data into helpers. The outputs
appear at `handle.<chain>.<module>` and, for every labelled contract, at `handle.<chain>.contracts.<label>`.

Each module on each chain is a cached state layer: a second run starts the chain from the cached state, and
editing a module rebuilds it and the layers after it only.

```ts
import { SetupModule } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Combinators](#combinators) · [Constructors](#constructors) · [Guards](#guards) · [Models](#models) · [References](#references)

## Combinators

### optional

Since 0.0.1. Stability: unstable.

Marks a dependency as optional: on a chain where it is not enabled, `ctx.modules.<name>` is `undefined`.

```ts
declare function optional<R extends Ref>(ref: R): R & { readonly optional: true }
```

## Constructors

### define

Since 0.0.1. Stability: unstable.

Defines a reusable setup module: a factory taking its options (decoded with `options`, at the call) and chains.

**Details**

`identifier` names the definition globally (`"devnet/tokens"`) and `version` is part of the cache key, so publish
a new version when its setup changes. `start`, when given, runs after setup in every process that starts the
devnet, like a process module's: the fields its instance gives each chain join the module's outputs, typed by `C`.

```ts
declare function define<C extends ModuleTypes.Contribution = never>(): <
  const Name extends string,
  Options = {},
  OptionsInput = Options,
  const Deps extends ReadonlyArray<ModuleTypes.AnyModuleRef> = readonly [],
  Data = {},
  Api = {},
  E = never,
  R = never
>(
  spec: {
    readonly name: Name
    readonly identifier: string
    readonly version: string
    readonly options?: Codec<Options, OptionsInput> | undefined
    readonly dependsOn?: Deps | undefined
    readonly inputs?: Readonly<Record<string, ContextTypes.Input>> | undefined
    readonly setup: (
      ctx: ContextTypes.SetupContext<ModuleTypes.OutputsOf<Deps, "effect">>,
      options: Options
    ) => Effect<Data & ModuleTypes.Serializable<Data, Name>, E, R>
    readonly expose?:
      | ((
        ctx: ContextTypes.ExposeContext<ModuleTypes.OutputsOf<Deps, "effect">>,
        data: ModuleTypes.Rehydrate<Data>,
        options: Options
      ) => Api)
      | undefined
    readonly start?:
      | ((
        context: ModuleTypes.ModuleRuntimeContext,
        options: Options
      ) => Effect<ModuleTypes.ModuleInstance, DevnetError, Scope | R>)
      | undefined
    readonly attach?:
      | ((
        context: ModuleTypes.ModuleRuntimeContext,
        options: Options,
        entries: Readonly<Record<string, ModuleTypes.ManifestEntry>>
      ) => Effect<ModuleTypes.ModuleInstance, DevnetError, Scope>)
      | undefined
  }
) => Factory<Name, OptionsInput, Data, Api, ModuleTypes.RequiredNames<Deps>, E, R, C>
```

### make

Since 0.0.1. Stability: unstable.

Declares an inline setup module whose `setup` is an effect.

**Details**

`setup` gets the Effect context and returns its data; failures keep their type as the `cause` of `ModuleFailed`,
and its requirements join the devnet layer's. `expose` gets the rehydrated data and returns helpers, which may
return effects or Promises: each handle gets them in its own style. Without `version`, the cache key includes
the text of `setup`, so editing it rebuilds the module.

**Gotchas**

The text of `setup` does not include the functions it calls: after editing one of those, bump `version`.

```ts
declare function make<
  const Name extends string,
  const Chains extends string,
  const Deps extends ReadonlyArray<ModuleTypes.AnyModuleRef> = readonly [],
  Data = {},
  Api = {},
  E = never,
  R = never
>(
  spec: {
    readonly name: Name
    readonly version?: string | undefined
    readonly chains: ReadonlyArray<Chains>
    readonly dependsOn?: Deps | undefined
    readonly inputs?: Readonly<Record<string, ContextTypes.Input>> | undefined
    readonly setup: (
      ctx: ContextTypes.SetupContext<ModuleTypes.OutputsOf<Deps, "effect">>
    ) => Effect<Data & ModuleTypes.Serializable<Data, Name>, E, R>
    readonly expose?:
      | ((
        ctx: ContextTypes.ExposeContext<ModuleTypes.OutputsOf<Deps, "effect">>,
        data: ModuleTypes.Rehydrate<Data>
      ) => Api)
      | undefined
  }
): SetupModule<Name, Data, Api, ModuleTypes.RequiredNames<Deps>, Chains, E, R>
```

**Example** (A module that deploys a contract)

```ts
import { SetupModule } from "devnet/effect"
import { Effect } from "effect"

const vault = SetupModule.make({
  name: "vault",
  chains: ["app"],
  setup: (ctx) => Effect.map(ctx.deploy({ label: "vault", artifact: Vault }), (contract) => ({ vault: contract }))
})
```

## Guards

### isSetupModule

Since 0.0.1. Stability: unstable.

Checks whether a value is a setup module.

```ts
declare function isSetupModule(u: unknown): u is Any
```

## Models

### Any

Since 0.0.1. Stability: unstable.

Any setup module.

```ts
type Any = ModuleTypes.AnySetupModule
```

### Artifact

Since 0.0.1. Stability: unstable.

A compiled contract: ABI and creation bytecode.

```ts
type Artifact<abi extends ContextTypes.Artifact["abi"] = ContextTypes.Artifact["abi"]> = ContextTypes.Artifact<
  abi
>
```

### CacheMode (type)

Since 0.0.1. Stability: unstable.

How setup modules use the cache: `"use"` reads it and builds what is missing, `"frozen"` fails on anything missing
or stale, `"off"` neither reads nor writes it.

```ts
type CacheMode = ModuleCache.Mode
```

### Context

Since 0.0.1. Stability: unstable.

The context of an Effect `setup`: deploys, sends, chain time and recorded inputs on one chain, as effects.

```ts
type Context<Modules> = ContextTypes.SetupContext<Modules>
```

### ExposeContext

Since 0.0.1. Stability: unstable.

The context of `expose`: the chain, its client, the module's accounts and its dependencies' outputs.

```ts
type ExposeContext<Modules> = ContextTypes.ExposeContext<Modules>
```

### Factory

Since 0.0.1. Stability: unstable.

A reusable setup module, from `define`: call it with options and chains to get a module.

```ts
interface Factory<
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
```

### Input

Since 0.0.1. Stability: unstable.

A value known at declaration that the module's cache key includes: an artifact, a file path, a directory, or a value.

**Details**

`{ directory, include }` is hashed by the relative path and contents of every file the `include` globs match (all
files without it), listed again on each run: adding, removing or editing a matching file rebuilds the layer.

```ts
type Input = ContextTypes.Input
```

### Outputs

Since 0.0.1. Stability: unstable.

The outputs of the modules in a `dependsOn` list, by name, as the Effect handle has them.

```ts
type Outputs<Deps extends ReadonlyArray<Ref>> = ModuleTypes.OutputsOf<Deps, "effect">
```

### Ref

Since 0.0.1. Stability: unstable.

A module named in `dependsOn`: a module, or a reusable module's `ref`.

```ts
interface Ref<out Name extends string = string, out Data = any, out Api = any> {
  readonly [ModuleTypes.ModuleRefTypeId]: {
    readonly _Name: Types.Covariant<Name>
    readonly _Data: Types.Covariant<Data>
    readonly _Api: Types.Covariant<Api>
  }
  readonly name: Name
  readonly optional?: boolean | undefined
}
```

**Members**

- `optional`: `true` for a dependency that may be missing: `ctx.modules.<name>` is then `undefined`.

### SetupModule

Since 0.0.1. Stability: unstable.

A setup module enabled on some chains.

```ts
interface SetupModule<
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
  readonly identifier: string
  readonly chains: ReadonlyArray<Chains>
  readonly dependsOn: ReadonlyArray<Ref>
  readonly version: string
  as<const N extends string>(name: N): SetupModule<N, Data, Api, Deps, Chains, E, R, C>
  on<const C2 extends string>(...chains: ReadonlyArray<C2>): SetupModule<Name, Data, Api, Deps, C2, E, R, C>
}
```

**Members**

- `identifier`: Its global identity (`"devnet/tokens"`), kept by `as`; the name for an inline module.
- `version`: Part of the cache key: the package version of a reusable module, a hash of `setup` for an inline one.
- `as`: Renames the module, so it can be enabled twice in a devnet, with other options or chains.
- `on`: Retargets the module to other chains.

## References

### CacheDirectory

Since 0.0.1. Stability: unstable.

Where setup module layers are cached; `undefined` (the default) reads `DEVNET_CACHE_DIR` (its `modules`
directory), then uses `.devnet/cache` in the working directory.

```ts
declare const CacheDirectory: EffectContext.Reference<string | undefined>
```

### CacheMode

Since 0.0.1. Stability: unstable.

The cache mode of setup modules; `undefined` (the default) reads `DEVNET_CACHE`, and `"use"` when it is unset.

**When to use**

Use when CI restores a cache: `"frozen"` fails the run on a stale cache instead of rebuilding it under load.

**Details**

Each module on each chain is a layer, keyed by the previous layer, the module's identifier, name, version and
encoded options, its dependencies, the chain's declaration, the anvil version, and the files its setup read
(checked again on every run). A run starts the chain from the deepest valid layer and runs only the setups after
it. A fork without a pinned `blockNumber` is never cached.

**Gotchas**

Values recorded with `ctx.input` are part of a layer's key when it is written but cannot be checked again without
running setup: declare values that change between runs in the module's `inputs` instead.

```ts
declare const CacheMode: EffectContext.Reference<CacheMode | undefined>
```
