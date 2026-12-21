# devnet/effect/Devnet

A devnet: several chains, declared once, started together.

A declaration names its chains in a record (`{ l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) }`) and
the modules it enables. The record form (`Devnet.define`) and the builder (`Devnet.make(id).add(…).enable(…)`)
give equal values. Mistakes (a reserved or duplicate name, an undeclared parent, a module on an undeclared
chain) are type errors, and the same messages are thrown when a declaration is built dynamically.

```ts
import { Devnet } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Combinators](#combinators) · [Constants](#constants) · [Constructors](#constructors) · [Errors](#errors) · [Getters](#getters) · [Guards](#guards) · [Layers](#layers) · [Models](#models) · [Namespaces](#namespaces) · [References](#references) · [Schemas](#schemas) · [Services](#services-1) · [Utility types](#utility-types) · [Utils](#utils)

## Combinators

### withChainIds

Since 0.0.1. Stability: unstable.

Derives a declaration that runs some chains on other chain ids, with the same chains, modules and options (or
another `cache`), so a second declaration does not repeat the module list.

**When to use**

Use when code under test only knows some chain ids, such as an indexer that serves chain 1 and 11155111, or a
library whose deployments are keyed by chain id.

**Details**

The derived declaration has its own identifier (`id`, by default the original's with the new ids, such as
`local@l1-1`), so its services, Vitest slots and dev accounts derived by label are its own, and its fingerprint
differs, so setup modules cache their layers apart. Chains not named keep their ids, and the result is checked
as a new declaration: two chains on one id throw `DeclarationError`. `cache` replaces the original's, such as
`{ kind: "full" }` for an indexer that needs block history; the other options are kept.

**Gotchas**

With several chains and no `id`, the identifier's type is `` `local@${string}` ``: pass `id` when two declarations
derived from one must have types that tell them apart.

```ts
declare function withChainIds<const ChainIds extends Readonly<Record<string, number>>, const Id extends string = never>(
  chainIds: ChainIds,
  options?: { readonly id?: Id | undefined; readonly cache?: Options["cache"] } | undefined
): <D extends Devnet.Any>(
  self: D & (keyof ChainIds extends ChainNames<D> ? unknown : never)
) => WithChainIds<D, ChainIds, IdentifierOf<D, ChainIds, Id>>
declare function withChainIds<
  D extends Devnet.Any,
  const ChainIds extends ChainIdsOf<D>,
  const Id extends string = never
>(
  self: D,
  chainIds: OnlyChainsOf<D, ChainIds>,
  options?: { readonly id?: Id | undefined; readonly cache?: Options["cache"] } | undefined
): WithChainIds<D, ChainIds, IdentifierOf<D, ChainIds, Id>>
```

**Example** (A copy on chain id 1)

```ts
import { Chain, Devnet } from "devnet/effect"

const Local = Devnet.define({ id: "local", chains: { l1: Chain.ethereum() } })
const OnMainnetId = Devnet.withChainIds(Local, { l1: 1 })

OnMainnetId.identifier // => "local@l1-1"
OnMainnetId.chains.l1.chainId // => 1
Local.pipe(Devnet.withChainIds({ l1: 1 }, { id: "indexed" })).identifier // => "indexed"
Devnet.withChainIds(Local, { l1: 1 }, { cache: { kind: "full" } }).options.cache // => { kind: "full" }
```

## Constants

### reservedNames

Since 0.0.1. Stability: unstable.

The names a chain may not take: they are members of the devnet handle, where chains also appear (`devnet.l1`),
or JavaScript hazards such as `then`, which would make the Promise handle awaitable.

```ts
declare const reservedNames: ReadonlySet<string>
```

**Example** (Checking a name)

```ts
import { Devnet } from "devnet/effect"

Devnet.reservedNames.has("then") // => true
Devnet.reservedNames.has("l1") // => false
```

## Constructors

### define

Since 0.0.1. Stability: unstable.

Declares a devnet from a record: `id` (`"devnet"` by default), `chains`, `modules`, `anvil`, `accounts` and
`genesisTimestamp`.

```ts
declare function define<
  const Chains extends ChainRecord,
  const Id extends string = "devnet",
  const Ms extends ReadonlyArray<AnyModule> = readonly []
>(
  config: {
    readonly id?: Id | undefined
    readonly chains: Chains & CheckChains<Chains, {}, Chains>
    readonly modules?: (Ms & CheckModules<Chains, Ms[number], Ms>) | undefined
    readonly anvil?: Declaration.DevnetOptions["anvil"]
    readonly accounts?: Declaration.DevnetOptions["accounts"]
    readonly genesisTimestamp?: Declaration.DevnetOptions["genesisTimestamp"]
    readonly cache?: Declaration.DevnetOptions["cache"]
  }
): Devnet<Id, Chains, Ms[number]>
```

**Example** (The record form equals the builder)

```ts
import { Chain, Devnet } from "devnet/effect"

const record = Devnet.define({ id: "local", chains: { l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) } })
const builder = Devnet.make("local").add({ l1: Chain.ethereum() }).add({ op: Chain.opStack({ parent: "l1" }) })

Devnet.fingerprint(record) === Devnet.fingerprint(builder) // => true
```

### make

Since 0.0.1. Stability: unstable.

Starts a declaration with no chains, to build with `.add` and `.enable`.

```ts
declare function make<const Id extends string>(
  identifier: Id,
  options?: Declaration.DevnetOptions
): Devnet<Id, {}, never>
```

**Example** (A builder declaration)

```ts
import { Chain, Devnet } from "devnet/effect"

class Local extends Devnet.make("local")
  .add({ l1: Chain.ethereum() })
  .add({ op: Chain.opStack({ parent: "l1" }) })
{}
```

**See also**

- [`define`](Devnet.md#define) for the record form

## Errors

### DeclarationError

Since 0.0.1. Stability: unstable.

A declaration that breaks a naming, parent or module rule, thrown when it is built. Its message is the text of
the type error the same declaration gets when written statically.

```ts
const DeclarationError = DeclarationErrorClass
```

## Getters

### describe

Since 0.0.1. Stability: unstable.

Describes the running devnet of a declaration.

```ts
declare function describe<D extends Devnet.Any>(
  self: D
): Effect.Effect<Manifest, DevnetError.DevnetError, DevnetServiceId<Devnet.Identifier<D>>>
```

## Guards

### isDevnet

Since 0.0.1. Stability: unstable.

Checks whether a value is a devnet declaration.

```ts
declare function isDevnet(u: unknown): u is Devnet.Any
```

## Layers

### layer

Since 0.0.1. Stability: unstable.

Starts a devnet for the layer's lifetime and provides its services.

**Details**

Chains start after their parents, process modules after their chains and dependencies, and everything else at
once (bounded by `Concurrency`). The first failure stops the rest, and every process stops with the layer: modules
before chains, children before parents. `Isolation.OnReady` hooks run once everything is up.

**Gotchas**

Each call returns a new layer, and each layer value builds its own devnet: bind it once
(`const LocalLive = Devnet.layer(Local)`) and reuse the value. Use `Layer.fresh(LocalLive)` for a second, separate
devnet.

```ts
declare function layer<D extends Devnet.Any>(
  self: D
): Layer.Layer<Services<D>, DevnetError.DevnetError, Requirements<D>>
```

**Example** (A test layer)

```ts
import { Backend, Binary, Chain, Devnet } from "devnet/effect"
import { Layer } from "effect"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) }) {}

export const LocalLive = Devnet.layer(Local).pipe(Layer.provide(Backend.layerProcess))
```

### layerAttach

Since 0.0.1. Stability: unstable.

Uses a devnet another process started, from its manifest, without starting anything.

**When to use**

Use when one Vitest global setup starts the devnet and passes its manifest to the workers.

**Details**

Every chain's handle talks to the manifest's URL after checking, with one `anvil_metadata` call, that the node there
is the one the manifest describes (`ReadinessFailed` otherwise). Attached chains have the status `Attached`, no
logs, and cannot be restarted. Modules attach from their manifest entries; a module without `attach` fails with
`Unsupported`. `OnReady` hooks do not run: isolation belongs to the process that started the devnet.

**Gotchas**

A manifest from another declaration (a different fingerprint) is a defect: restart the run so the devnet and the
workers agree.

```ts
declare function layerAttach<D extends Devnet.Any>(
  self: D,
  manifest: Manifest
): Layer.Layer<Services<D>, DevnetError.DevnetError, FileSystem.FileSystem | Path.Path>
```

### layerIsolated

Since 0.0.1. Stability: unstable.

Starts a private devnet for the same declaration as `manifest`: new processes, new ports, its own isolation.

**When to use**

Use when a test file moves time, reorganises blocks or otherwise changes a chain in ways that would disturb the
other files sharing a devnet.

**Details**

Each chain starts from the original devnet's baseline (the state file the manifest names), so setup does not run
again; process modules start fresh (their mode is `"isolated"`), and `OnReady` hooks run for the private devnet.

```ts
declare function layerIsolated<D extends Devnet.Any>(
  self: D,
  manifest: Manifest
): Layer.Layer<Services<D>, DevnetError.DevnetError, Requirements<D>>
```

## Models

### Devnet (type)

Since 0.0.1. Stability: unstable.

A devnet declaration: its identifier, its chains by name, and its modules. Pure data, and extendable as a class
(`class Local extends Devnet.make("local").add({ … }) {}`).

```ts
interface Devnet<Id extends string, Chains extends ChainRecord = {}, Modules extends AnyModule = never>
  extends Pipeable.Pipeable, Inspectable.Inspectable
{
  new(_: never): {}
  readonly [Declaration.TypeId]: typeof Declaration.TypeId
  readonly identifier: Id
  readonly chains: Chains
  readonly modules: ReadonlyArray<Modules>
  readonly options: Options
  add<const A extends ChainRecord>(
    chains: A & CheckChains<Merge<Chains, A>, Chains, A>
  ): Devnet<Id, Merge<Chains, A>, Modules>
  enable<const A extends ReadonlyArray<AnyModule>>(
    ...modules: A & CheckModules<Chains, Modules | A[number], A, Modules>
  ): Devnet<Id, Chains, Modules | A[number]>
}
```

**Members**

- `add`: Adds chains by name.
- `enable`: Enables modules on the declared chains.

### Handle

Since 0.0.1. Stability: unstable.

A running devnet: its members, and each chain at the top level (`devnet.l1`).

```ts
type Handle<D> =
  & HandleMembers<D>
  & { readonly [K in Devnet.ChainName<D>]: EffectChain<D, K> }
  & DevnetSurface<D, "effect">
```

### HandleMembers

Since 0.0.1. Stability: unstable.

The members of a running devnet, next to its chains.

```ts
interface HandleMembers<D> extends Inspectable.Inspectable {
  readonly identifier: Devnet.Identifier<D>
  readonly chains: { readonly [K in Devnet.ChainName<D>]: EffectChain<D, K> }
  readonly accounts: ReadonlyArray<PrivateKeyAccount>
  readonly logs: Stream.Stream<Logs.LogLine>
  readonly status: Effect.Effect<{ readonly [K in Devnet.ChainName<D>]: Chain.Status }>
  readonly restart: (
    options?: { readonly chain?: Devnet.ChainName<D> | undefined }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly isolation: Isolation.Registry
  readonly snapshot: Effect.Effect<SnapshotValue, DevnetError.DevnetError>
  readonly revert: (snapshot: SnapshotValue) => Effect.Effect<void, DevnetError.DevnetError>
  readonly reset: Effect.Effect<void, DevnetError.DevnetError>
  readonly clock: DevnetClock
  readonly manifest: Effect.Effect<Manifest, DevnetError.DevnetError>
}
```

**Members**

- `chains`: Every chain by name; each is also a member of the handle itself (`devnet.l1`).
- `accounts`: The first declared chain's dev accounts.
- `logs`: The log lines of every node and module, merged.
- `restart`: Restarts one chain, or every chain in declaration order.
- `snapshot`: A snapshot of every chain and isolation participant.
- `revert`: Reverts every participant of a snapshot; the snapshot stays usable, the later ones are dropped.
- `reset`: Reverts to the baseline taken when the devnet became ready, reloading in place when a chain was broken.
- `clock`: The clock every chain shares: `now`, `advance`, `warp`.
- `manifest`: Describes the devnet for another process, which can attach to it with `layerAttach`.

### Manifest (type)

Since 0.0.1. Stability: unstable.

A running devnet, described for another process: its fingerprint, and each chain's URLs, node identity, dev
accounts and module entries. JSON and structured-clone safe; fork upstream URLs never appear in it.

```ts
type Manifest = ManifestInternal.Manifest
```

### Options

Since 0.0.1. Stability: unstable.

Which anvil a devnet runs, the dev accounts of its chains, and the genesis time of its fresh chains.

**Details**

`genesisTimestamp: "now"` reads the wall clock (Effect's `Clock`) once when the devnet starts, and starts every
chain with an `empty` source and no `timestamp` of its own there. Time then moves with blocks, as with the pinned
default. Setup modules of such a devnet are never cached: a cached layer would bring back the time it was recorded
at.

**Gotchas**

`"now"` is the time of the `Clock` the layer is built with. Under `TestClock` (`@effect/vitest`'s `layer` without
`excludeTestServices`) that is the test clock's time, 1970-01-01 unless the test sets it.

```ts
type Options = Declaration.DevnetOptions
```

**Example** (Starting at the wall clock)

```ts
import { Chain, Devnet } from "devnet/effect"

class Local extends Devnet.make("local", { genesisTimestamp: "now" }).add({ l1: Chain.ethereum() }) {}
```

### Requirements

Since 0.0.1. Stability: unstable.

What `layer(D)` needs: a process backend, the anvil binary resolver, the file system and HTTP, plus what its
modules need.

```ts
type Requirements<D> =
  | Backend.Backend
  | Binary.Binary
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient
  | SetupRequirements<D>
  | ProcessRequirements<D>
```

### Services

Since 0.0.1. Stability: unstable.

The services `layer(D)` provides: the devnet (`tag`), each chain (`chain`), the isolation registry and what process
modules contribute.

```ts
type Services<D> = LayerServices<D>
```

## Namespaces

### Devnet (namespace)

Since 0.0.1. Stability: unstable.

Type-level helpers for `Devnet`.

#### Devnet.Any

Since 0.0.1. Stability: unstable.

Any devnet declaration.

```ts
type Any = Declaration.AnyDevnet
```

#### Devnet.ChainName

Since 0.0.1. Stability: unstable.

The chain names of a declaration.

```ts
type ChainName<D> = ChainNames<D>
```

#### Devnet.Identifier

Since 0.0.1. Stability: unstable.

The identifier of a declaration.

```ts
type Identifier<D> = IdOf<D>
```

## References

### Concurrency

Since 0.0.1. Stability: unstable.

How many chains and modules start at once: unbounded by default.

```ts
declare const Concurrency: Context.Reference<number | "unbounded">
```

### DataDir

Since 0.0.1. Stability: unstable.

Where devnets keep their files (the system temp directory's `devnet` by default). Each running devnet gets a
fresh directory inside, removed when it stops.

```ts
declare const DataDir: Context.Reference<string>
```

### RpcTracing

Since 0.0.1. Stability: unstable.

Whether each JSON-RPC request gets an `rpc <method>` span under the `use` that sent it. Off by default; read when a
chain starts.

```ts
declare const RpcTracing: Context.Reference<boolean>
```

## Schemas

### Manifest

Since 0.0.1. Stability: unstable.

The schema of `Manifest`, to check one that crossed a process boundary.

```ts
const Manifest = ManifestInternal.Manifest
```

## Services

### chain

Since 0.0.1. Stability: unstable.

The service of one running chain, keyed by devnet and chain name.

**Details**

The service is an `Effect` of the chain, so `yield*`, `Effect.map` and `Effect.flatMap` take it directly. A union
of names (`"l1" | "op"`) gives one service that requires each named chain, which `layer` provides; its client
has the actions every named chain shares, so `client.extend(…)` works on it.

**Gotchas**

Without `layer` (or `DevnetTest.layer`) the type checker reports the missing requirement. When a harness hides
it, yielding the service dies with a `DevnetError` whose `NotProvided` reason names the declaration and the layer
to provide, instead of Effect's bare `Service not found`.

```ts
declare function chain<D extends Devnet.Any, const K extends Devnet.ChainName<D>>(
  self: D,
  chain: K
): Context.Service<ChainServiceIds<Devnet.Identifier<D>, K>, EffectChain<D, K>>
```

**Example** (Using a chain)

```ts
const program = Effect.gen(function*() {
  const op = yield* Devnet.chain(Local, "op")
  return yield* op.use((client) => client.getBlockNumber())
})
```

### module

Since 0.0.1. Stability: unstable.

The service of one setup module's outputs on one chain.

```ts
declare function module<D extends Devnet.Any, const K extends Devnet.ChainName<D>, const M extends ModuleNamesOn<D, K>>(
  self: D,
  chain: K,
  module: M
): Context.Service<ModuleServiceId<Devnet.Identifier<D>, K, M>, EffectModuleOutput<D, K, M>>
```

### tag

Since 0.0.1. Stability: unstable.

The service of a running devnet, provided by `layer`.

```ts
declare function tag<D extends Devnet.Any>(self: D): Context.Service<DevnetServiceId<Devnet.Identifier<D>>, Handle<D>>
```

## Utility types

### DerivedIdentifier

Since 0.0.1. Stability: unstable.

The identifier `withChainIds` gives a derived declaration without an `id`: `local@l1-1` for `{ l1: 1 }`, and
`` `local@${string}` `` for several chains, whose order the types do not keep.

```ts
type DerivedIdentifier<Id extends string, ChainIds> = [SingleKey<ChainIds>] extends [never] ? `${Id}@${string}`
  : `${Id}@${SingleKey<ChainIds> & string}-${ChainIds[SingleKey<ChainIds>] & number}`
```

### WithChainIds

Since 0.0.1. Stability: unstable.

The declaration `withChainIds` derives: `D`'s chains with the ids of `ChainIds`, its modules, under `Id`.

```ts
type WithChainIds<D, ChainIds, Id extends string> = Devnet<
  Id,
  {
    readonly [K in keyof ChainsOf<D>]: K extends keyof ChainIds
      ? ChainsOf<D>[K] extends ChainConfig<infer F, number, infer P> ? ChainConfig<F, ChainIds[K] & number, P>
      : ChainsOf<D>[K]
      : ChainsOf<D>[K]
  },
  ModulesOf<D>
>
```

## Utils

### fingerprint

Since 0.0.1. Stability: unstable.

Returns the SHA-256 (hex) of a declaration's canonical form: its chains in order with their resolved chain ids,
hardforks, sources and options, and its modules.

**Details**

Pure and deterministic. Fork URLs, request headers and `Redacted` values never enter it: a fork is identified by
its chain id and block. Workers use it to refuse attaching to a devnet started from another declaration.

```ts
declare function fingerprint(self: Devnet.Any): string
```
