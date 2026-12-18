# devnet/promise/module

Setup modules for the Promise API: `module` for one devnet, `defineModule` for a reusable one.

```ts
import { … } from "devnet"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Models](#models)

## Constructors

### defineModule

Since 0.0.1. Stability: unstable.

Defines a reusable setup module, for a package or a shared config: a factory taking its options and chains.

**Details**

`options` is a Schema: options are decoded where the factory is called (bad options throw there), and their encoded
form is part of the cache key, with `identifier` and `version`. The factory's `ref` names the module in another
module's `dependsOn`.

```ts
declare function defineModule<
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
      ctx: ContextTypes.ModuleContext<ModuleTypes.OutputsOf<Deps>>,
      options: Options
    ) => ModuleTypes.SetupResult<Data, Name, E, R>
    readonly expose?:
      | ((
        ctx: ContextTypes.ExposeContext<ModuleTypes.OutputsOf<Deps>>,
        data: ModuleTypes.Rehydrate<Data>,
        options: Options
      ) => Api)
      | undefined
  }
): Internal.ModuleFactory<Name, OptionsInput, Data, Api, ModuleTypes.RequiredNames<Deps>, E, R>
```

**Example** (Options decoded where the module is enabled)

```ts
import { defineModule } from "devnet"
import { Schema } from "effect"

const token = defineModule({
  name: "token",
  identifier: "example/token",
  version: "1.0.0",
  options: Schema.Struct({ symbol: Schema.String }),
  setup: async (_ctx, options) => ({ symbol: options.symbol })
})

token({ chains: ["l1"], symbol: "USDC" }).name // => "token"
token.ref.name // => "token"
```

### module

Since 0.0.1. Stability: unstable.

Declares a setup module for one devnet: `setup` runs once on each of its chains and returns data (contracts it
deployed, addresses, numbers); `expose` turns the data into helpers.

**Details**

The outputs appear at `devnet.<chain>.<name>` on the chains it lists, and every labelled contract also at
`devnet.<chain>.contracts.<label>`. `setup` may return a Promise or an Effect. Its data must be JSON-safe
(bigints and `ContractRef`s included): it is cached with the chain's state and sent to workers. Without `version`,
the cache key includes the text of `setup`, so editing it rebuilds the module and the ones after it.

**Gotchas**

- `deploy` uses CREATE2, so `msg.sender` in a constructor is the CREATE2 factory: pass an owner explicitly, or
  deploy with `salt: "none"` from `ctx.accounts.deployer`.
- The text of `setup` does not include the functions it calls: after editing one of those, bump `version`.

```ts
declare function module<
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
      ctx: ContextTypes.ModuleContext<ModuleTypes.OutputsOf<Deps>>
    ) => ModuleTypes.SetupResult<Data, Name, E, R>
    readonly expose?:
      | ((ctx: ContextTypes.ExposeContext<ModuleTypes.OutputsOf<Deps>>, data: ModuleTypes.Rehydrate<Data>) => Api)
      | undefined
  }
): ModuleTypes.SetupModule<Name, Data, Api, ModuleTypes.RequiredNames<Deps>, Chains, E, R>
```

**Example** (Deploy a token, expose a helper)

```ts
import { module } from "devnet"

const tokens = module({
  name: "tokens",
  chains: ["l1"],
  setup: async (ctx) => ({ usdc: await ctx.deploy({ label: "USDC", artifact: Token }) }),
  expose: (ctx, data) => ({ supply: () => data.usdc.read.totalSupply() })
})
```

## Models

### ExposeContext

Since 0.0.1. Stability: unstable.

The context of `expose`.

```ts
type ExposeContext<Modules> = ContextTypes.ExposeContext<Modules>
```

### ModuleContext

Since 0.0.1. Stability: unstable.

The context of a Promise `setup`.

```ts
type ModuleContext<Modules> = ContextTypes.ModuleContext<Modules>
```

### Outputs

Since 0.0.1. Stability: unstable.

The outputs of the modules in a `dependsOn` list, by name, as the Promise handle has them.

```ts
type Outputs<Deps extends ReadonlyArray<ModuleTypes.AnyModuleRef>> = ModuleTypes.OutputsOf<Deps>
```
