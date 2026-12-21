/**
 * A devnet: several chains, declared once, started together.
 *
 * A declaration names its chains in a record (`{ l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) }`) and
 * the modules it enables. The record form (`Devnet.define`) and the builder (`Devnet.make(id).add(…).enable(…)`)
 * give equal values. Mistakes (a reserved or duplicate name, an undeclared parent, a module on an undeclared
 * chain) are type errors, and the same messages are thrown when a declaration is built dynamically.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import { dual } from "effect/Function"
import type * as HttpClient from "effect/http/HttpClient"
import type * as Inspectable from "effect/Inspectable"
import * as Layer from "effect/Layer"
import type * as Path from "effect/Path"
import type * as Pipeable from "effect/Pipeable"
import type * as Stream from "effect/Stream"
import type { PrivateKeyAccount } from "viem/accounts"

import type * as Backend from "./Backend.ts"
import type * as Binary from "./Binary.ts"
import type * as Chain from "./Chain.ts"
import type * as DevnetError from "./DevnetError.ts"
import type { DevnetClock } from "./internal/chainClock.ts"
import type { ChainConfig, ChainRecord } from "./internal/chainConfig.ts"
import * as DataDirInternal from "./internal/dataDir.ts"
import * as Declaration from "./internal/declaration.ts"
import * as Fingerprint from "./internal/fingerprint.ts"
import * as ManifestInternal from "./internal/manifest.ts"
import type { AnyModule } from "./internal/moduleTypes.ts"
import { DeclarationError as DeclarationErrorClass } from "./internal/names.ts"
import { reservedChainNames } from "./internal/reserved.ts"
import * as RpcTracingInternal from "./internal/rpcTracing.ts"
import type { SnapshotValue } from "./internal/snapshotStore.ts"
import * as Startup from "./internal/startup.ts"
import type {
  ChainNames,
  ChainServiceIds,
  ChainsOf,
  DevnetServiceId,
  DevnetSurface,
  EffectChain,
  EffectModuleOutput,
  IdOf,
  ModuleNamesOn,
  ModuleServiceId,
  ModulesOf,
  ProcessRequirements,
  Requirements as SetupRequirements,
  Services as LayerServices
} from "./internal/surface.ts"
import type { CheckChains, CheckModules } from "./internal/validation.ts"
import type * as Isolation from "./Isolation.ts"
import type * as Logs from "./Logs.ts"

/**
 * A devnet declaration: its identifier, its chains by name, and its modules. Pure data, and extendable as a class
 * (`class Local extends Devnet.make("local").add({ … }) {}`).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Devnet<Id extends string, Chains extends ChainRecord = {}, Modules extends AnyModule = never>
  extends Pipeable.Pipeable, Inspectable.Inspectable
{
  new(_: never): {}
  readonly [Declaration.TypeId]: typeof Declaration.TypeId
  readonly identifier: Id
  readonly chains: Chains
  readonly modules: ReadonlyArray<Modules>
  readonly options: Options
  /** Adds chains by name. */
  add<const A extends ChainRecord>(
    chains: A & CheckChains<Merge<Chains, A>, Chains, A>
  ): Devnet<Id, Merge<Chains, A>, Modules>
  /** Enables modules on the declared chains. */
  enable<const A extends ReadonlyArray<AnyModule>>(
    ...modules: A & CheckModules<Chains, Modules | A[number], A, Modules>
  ): Devnet<Id, Chains, Modules | A[number]>
}

// Not exported, so a declaration emitted by a consumer spells the merged chains out instead of naming this alias.
type Merge<A, B> = {
  readonly [K in keyof A | keyof B]: K extends keyof B ? B[K] : K extends keyof A ? A[K] : never
}

/**
 * Type-level helpers for `Devnet`.
 *
 * @stability unstable
 * @since 0.0.1
 */
export declare namespace Devnet {
  /**
   * Any devnet declaration.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  export type Any = Declaration.AnyDevnet
  /**
   * The identifier of a declaration.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  export type Identifier<D> = IdOf<D>
  /**
   * The chain names of a declaration.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  export type ChainName<D> = ChainNames<D>
}

/**
 * Which anvil a devnet runs, the dev accounts of its chains, and the genesis time of its fresh chains.
 *
 * **Details**
 *
 * `genesisTimestamp: "now"` reads the wall clock (Effect's `Clock`) once when the devnet starts, and starts every
 * chain with an `empty` source and no `timestamp` of its own there. Time then moves with blocks, as with the pinned
 * default. Setup modules of such a devnet are never cached: a cached layer would bring back the time it was recorded
 * at.
 *
 * **Gotchas**
 *
 * `"now"` is the time of the `Clock` the layer is built with. Under `TestClock` (`@effect/vitest`'s `layer` without
 * `excludeTestServices`) that is the test clock's time, 1970-01-01 unless the test sets it.
 *
 * **Example** (Starting at the wall clock)
 *
 * ```ts
 * import { Chain, Devnet } from "devnet/effect"
 *
 * class Local extends Devnet.make("local", { genesisTimestamp: "now" }).add({ l1: Chain.ethereum() }) {}
 * ```
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Options = Declaration.DevnetOptions

/**
 * A declaration that breaks a naming, parent or module rule, thrown when it is built. Its message is the text of
 * the type error the same declaration gets when written statically.
 *
 * @stability unstable
 * @category errors
 * @since 0.0.1
 */
export const DeclarationError = DeclarationErrorClass

/**
 * Starts a declaration with no chains, to build with `.add` and `.enable`.
 *
 * **Example** (A builder declaration)
 *
 * ```ts
 * import { Chain, Devnet } from "devnet/effect"
 *
 * class Local extends Devnet.make("local")
 *   .add({ l1: Chain.ethereum() })
 *   .add({ op: Chain.opStack({ parent: "l1" }) })
 * {}
 * ```
 *
 * @see {@link define} for the record form
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const make = Declaration.make

/**
 * Declares a devnet from a record: `id` (`"devnet"` by default), `chains`, `modules`, `anvil`, `accounts` and
 * `genesisTimestamp`.
 *
 * **Example** (The record form equals the builder)
 *
 * ```ts import.meta.vitest
 * import { Chain, Devnet } from "devnet/effect"
 *
 * const record = Devnet.define({ id: "local", chains: { l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) } })
 * const builder = Devnet.make("local").add({ l1: Chain.ethereum() }).add({ op: Chain.opStack({ parent: "l1" }) })
 *
 * Devnet.fingerprint(record) === Devnet.fingerprint(builder) // => true
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const define = Declaration.defineDevnet

// The one key of a record type, or `never` when it has none or several.
type SingleKey<T> = { [K in keyof T]-?: [Exclude<keyof T, K>] extends [never] ? K : never }[keyof T]

/**
 * The identifier `withChainIds` gives a derived declaration without an `id`: `local@l1-1` for `{ l1: 1 }`, and
 * `` `local@${string}` `` for several chains, whose order the types do not keep.
 *
 * @stability unstable
 * @category utility types
 * @since 0.0.1
 */
export type DerivedIdentifier<Id extends string, ChainIds> = [SingleKey<ChainIds>] extends [never] ? `${Id}@${string}`
  : `${Id}@${SingleKey<ChainIds> & string}-${ChainIds[SingleKey<ChainIds>] & number}`

/**
 * The declaration `withChainIds` derives: `D`'s chains with the ids of `ChainIds`, its modules, under `Id`.
 *
 * @stability unstable
 * @category utility types
 * @since 0.0.1
 */
export type WithChainIds<D, ChainIds, Id extends string> = Devnet<
  Id,
  {
    readonly [K in keyof ChainsOf<D>]: K extends keyof ChainIds
      ? ChainsOf<D>[K] extends ChainConfig<infer F, number, infer P> ? ChainConfig<F, ChainIds[K] & number, P>
      : ChainsOf<D>[K]
      : ChainsOf<D>[K]
  },
  ModulesOf<D>
>

type IdentifierOf<D, ChainIds, Id extends string> = [Id] extends [never] ? DerivedIdentifier<IdOf<D>, ChainIds> : Id

type ChainIdsOf<D> = { readonly [K in ChainNames<D>]?: number }

type OnlyChainsOf<D, ChainIds> = ChainIds & { readonly [K in Exclude<keyof ChainIds, ChainNames<D>>]: never }

/**
 * Derives a declaration that runs some chains on other chain ids, with the same chains, modules and options (or
 * another `cache`), so a second declaration does not repeat the module list.
 *
 * **When to use**
 *
 * Use when code under test only knows some chain ids, such as an indexer that serves chain 1 and 11155111, or a
 * library whose deployments are keyed by chain id.
 *
 * **Details**
 *
 * The derived declaration has its own identifier (`id`, by default the original's with the new ids, such as
 * `local@l1-1`), so its services, Vitest slots and dev accounts derived by label are its own, and its fingerprint
 * differs, so setup modules cache their layers apart. Chains not named keep their ids, and the result is checked
 * as a new declaration: two chains on one id throw `DeclarationError`. `cache` replaces the original's, such as
 * `{ kind: "full" }` for an indexer that needs block history; the other options are kept.
 *
 * **Gotchas**
 *
 * With several chains and no `id`, the identifier's type is `` `local@${string}` ``: pass `id` when two declarations
 * derived from one must have types that tell them apart.
 *
 * **Example** (A copy on chain id 1)
 *
 * ```ts import.meta.vitest
 * import { Chain, Devnet } from "devnet/effect"
 *
 * const Local = Devnet.define({ id: "local", chains: { l1: Chain.ethereum() } })
 * const OnMainnetId = Devnet.withChainIds(Local, { l1: 1 })
 *
 * OnMainnetId.identifier // => "local@l1-1"
 * OnMainnetId.chains.l1.chainId // => 1
 * Local.pipe(Devnet.withChainIds({ l1: 1 }, { id: "indexed" })).identifier // => "indexed"
 * Devnet.withChainIds(Local, { l1: 1 }, { cache: { kind: "full" } }).options.cache // => { kind: "full" }
 * ```
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const withChainIds: {
  <const ChainIds extends Readonly<Record<string, number>>, const Id extends string = never>(
    chainIds: ChainIds,
    options?: { readonly id?: Id | undefined; readonly cache?: Options["cache"] } | undefined
  ): <D extends Devnet.Any>(
    self: D & (keyof ChainIds extends ChainNames<D> ? unknown : never)
  ) => WithChainIds<D, ChainIds, IdentifierOf<D, ChainIds, Id>>
  <D extends Devnet.Any, const ChainIds extends ChainIdsOf<D>, const Id extends string = never>(
    self: D,
    chainIds: OnlyChainsOf<D, ChainIds>,
    options?: { readonly id?: Id | undefined; readonly cache?: Options["cache"] } | undefined
  ): WithChainIds<D, ChainIds, IdentifierOf<D, ChainIds, Id>>
} = dual(
  (args) => isDevnet(args[0]),
  (
    self: Devnet.Any,
    chainIds: Readonly<Record<string, number>>,
    options?: { readonly id?: string | undefined; readonly cache?: Options["cache"] }
  ) =>
    Declaration.withChainIds(
      self,
      chainIds,
      options?.id ??
        `${self.identifier}@${Object.entries(chainIds).map(([name, chainId]) => `${name}-${chainId}`).join(",")}`,
      options?.cache === undefined ? self.options : { ...self.options, cache: options.cache }
    )
) as never

/**
 * Checks whether a value is a devnet declaration.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isDevnet: (u: unknown) => u is Devnet.Any = Declaration.isDevnet

/**
 * Returns the SHA-256 (hex) of a declaration's canonical form: its chains in order with their resolved chain ids,
 * hardforks, sources and options, and its modules.
 *
 * **Details**
 *
 * Pure and deterministic. Fork URLs, request headers and `Redacted` values never enter it: a fork is identified by
 * its chain id and block. Workers use it to refuse attaching to a devnet started from another declaration.
 *
 * @stability unstable
 * @category utils
 * @since 0.0.1
 */
export const fingerprint = (self: Devnet.Any): string => Fingerprint.fingerprint(self)

/**
 * The names a chain may not take: they are members of the devnet handle, where chains also appear (`devnet.l1`),
 * or JavaScript hazards such as `then`, which would make the Promise handle awaitable.
 *
 * **Example** (Checking a name)
 *
 * ```ts import.meta.vitest
 * import { Devnet } from "devnet/effect"
 *
 * Devnet.reservedNames.has("then") // => true
 * Devnet.reservedNames.has("l1") // => false
 * ```
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const reservedNames: ReadonlySet<string> = new Set(reservedChainNames)

/**
 * The members of a running devnet, next to its chains.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface HandleMembers<D> extends Inspectable.Inspectable {
  readonly identifier: Devnet.Identifier<D>
  /** Every chain by name; each is also a member of the handle itself (`devnet.l1`). */
  readonly chains: { readonly [K in Devnet.ChainName<D>]: EffectChain<D, K> }
  /** The first declared chain's dev accounts. */
  readonly accounts: ReadonlyArray<PrivateKeyAccount>
  /** The log lines of every node and module, merged. */
  readonly logs: Stream.Stream<Logs.LogLine>
  readonly status: Effect.Effect<{ readonly [K in Devnet.ChainName<D>]: Chain.Status }>
  /** Restarts one chain, or every chain in declaration order. */
  readonly restart: (
    options?: { readonly chain?: Devnet.ChainName<D> | undefined }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly isolation: Isolation.Registry
  /** A snapshot of every chain and isolation participant. */
  readonly snapshot: Effect.Effect<SnapshotValue, DevnetError.DevnetError>
  /** Reverts every participant of a snapshot; the snapshot stays usable, the later ones are dropped. */
  readonly revert: (snapshot: SnapshotValue) => Effect.Effect<void, DevnetError.DevnetError>
  /** Reverts to the baseline taken when the devnet became ready, reloading in place when a chain was broken. */
  readonly reset: Effect.Effect<void, DevnetError.DevnetError>
  /** The clock every chain shares: `now`, `advance`, `warp`. */
  readonly clock: DevnetClock
  /** Describes the devnet for another process, which can attach to it with `layerAttach`. */
  readonly manifest: Effect.Effect<Manifest, DevnetError.DevnetError>
}

/**
 * A running devnet: its members, and each chain at the top level (`devnet.l1`).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Handle<D> =
  & HandleMembers<D>
  & { readonly [K in Devnet.ChainName<D>]: EffectChain<D, K> }
  & DevnetSurface<D, "effect">

/**
 * The services `layer(D)` provides: the devnet (`tag`), each chain (`chain`), the isolation registry and what process
 * modules contribute.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Services<D> = LayerServices<D>

/**
 * What `layer(D)` needs: a process backend, the anvil binary resolver, the file system and HTTP, plus what its
 * modules need.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Requirements<D> =
  | Backend.Backend
  | Binary.Binary
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient
  | SetupRequirements<D>
  | ProcessRequirements<D>

/**
 * Starts a devnet for the layer's lifetime and provides its services.
 *
 * **Details**
 *
 * Chains start after their parents, process modules after their chains and dependencies, and everything else at
 * once (bounded by `Concurrency`). The first failure stops the rest, and every process stops with the layer: modules
 * before chains, children before parents. `Isolation.OnReady` hooks run once everything is up.
 *
 * **Gotchas**
 *
 * Each call returns a new layer, and each layer value builds its own devnet: bind it once
 * (`const LocalLive = Devnet.layer(Local)`) and reuse the value. Use `Layer.fresh(LocalLive)` for a second, separate
 * devnet.
 *
 * **Example** (A test layer)
 *
 * ```ts
 * import { Layer } from "effect"
 * import { Backend, Binary, Chain, Devnet } from "devnet/effect"
 *
 * class Local extends Devnet.make("local").add({ l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) }) {}
 *
 * export const LocalLive = Devnet.layer(Local).pipe(Layer.provide(Backend.layerProcess))
 * ```
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layer = <D extends Devnet.Any>(
  self: D
): Layer.Layer<Services<D>, DevnetError.DevnetError, Requirements<D>> =>
  Layer.effectContext(
    Startup.start(self, { _tag: "start" }).pipe(
      Effect.map((started) => started.context),
      Effect.withSpan("Devnet.layer", {
        attributes: { "devnet.id": self.identifier, "devnet.chains": Object.keys(self.chains).join(",") }
      })
    )
  ) as never

/**
 * The service of a running devnet, provided by `layer`.
 *
 * @stability unstable
 * @category services
 * @since 0.0.1
 */
export const tag = <D extends Devnet.Any>(
  self: D
): Context.Service<DevnetServiceId<Devnet.Identifier<D>>, Handle<D>> =>
  Declaration.keyFor(
    Declaration.devnetKey(self.identifier),
    Declaration.notProvided(self, "tag", (declaration) => `Devnet.tag(${declaration})`)
  ) as never

/**
 * The service of one running chain, keyed by devnet and chain name.
 *
 * **Details**
 *
 * The service is an `Effect` of the chain, so `yield*`, `Effect.map` and `Effect.flatMap` take it directly. A union
 * of names (`"l1" | "op"`) gives one service that requires each named chain, which `layer` provides; its client
 * has the actions every named chain shares, so `client.extend(…)` works on it.
 *
 * **Gotchas**
 *
 * Without `layer` (or `DevnetTest.layer`) the type checker reports the missing requirement. When a harness hides
 * it, yielding the service dies with a `DevnetError` whose `NotProvided` reason names the declaration and the layer
 * to provide, instead of Effect's bare `Service not found`.
 *
 * **Example** (Using a chain)
 *
 * ```ts
 * const program = Effect.gen(function*() {
 *   const op = yield* Devnet.chain(Local, "op")
 *   return yield* op.use((client) => client.getBlockNumber())
 * })
 * ```
 *
 * @stability unstable
 * @category services
 * @since 0.0.1
 */
export const chain: <D extends Devnet.Any, const K extends Devnet.ChainName<D>>(
  self: D,
  chain: K
) => Context.Service<ChainServiceIds<Devnet.Identifier<D>, K>, EffectChain<D, K>> = Declaration.chain

/**
 * The service of one setup module's outputs on one chain.
 *
 * @stability unstable
 * @category services
 * @since 0.0.1
 */
export const module: <D extends Devnet.Any, const K extends Devnet.ChainName<D>, const M extends ModuleNamesOn<D, K>>(
  self: D,
  chain: K,
  module: M
) => Context.Service<ModuleServiceId<Devnet.Identifier<D>, K, M>, EffectModuleOutput<D, K, M>> = Declaration.module

/**
 * Where devnets keep their files (the system temp directory's `devnet` by default). Each running devnet gets a
 * fresh directory inside, removed when it stops.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const DataDir: Context.Reference<string> = DataDirInternal.DataDir

/**
 * How many chains and modules start at once: unbounded by default.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const Concurrency: Context.Reference<number | "unbounded"> = Startup.Concurrency

/**
 * Whether each JSON-RPC request gets an `rpc <method>` span under the `use` that sent it. Off by default; read when a
 * chain starts.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const RpcTracing: Context.Reference<boolean> = RpcTracingInternal.RpcTracing

/**
 * A running devnet, described for another process: its fingerprint, and each chain's URLs, node identity, dev
 * accounts and module entries. JSON and structured-clone safe; fork upstream URLs never appear in it.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Manifest = ManifestInternal.Manifest

/**
 * The schema of `Manifest`, to check one that crossed a process boundary.
 *
 * @stability unstable
 * @category schemas
 * @since 0.0.1
 */
export const Manifest = ManifestInternal.Manifest

/**
 * Describes the running devnet of a declaration.
 *
 * @stability unstable
 * @category getters
 * @since 0.0.1
 */
export const describe = <D extends Devnet.Any>(
  self: D
): Effect.Effect<Manifest, DevnetError.DevnetError, DevnetServiceId<Devnet.Identifier<D>>> =>
  Effect.flatMap(tag(self), (handle) => handle.manifest)

/**
 * Uses a devnet another process started, from its manifest, without starting anything.
 *
 * **When to use**
 *
 * Use when one Vitest global setup starts the devnet and passes its manifest to the workers.
 *
 * **Details**
 *
 * Every chain's handle talks to the manifest's URL after checking, with one `anvil_metadata` call, that the node there
 * is the one the manifest describes (`ReadinessFailed` otherwise). Attached chains have the status `Attached`, no
 * logs, and cannot be restarted. Modules attach from their manifest entries; a module without `attach` fails with
 * `Unsupported`. `OnReady` hooks do not run: isolation belongs to the process that started the devnet.
 *
 * **Gotchas**
 *
 * A manifest from another declaration (a different fingerprint) is a defect: restart the run so the devnet and the
 * workers agree.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layerAttach = <D extends Devnet.Any>(
  self: D,
  manifest: Manifest
): Layer.Layer<Services<D>, DevnetError.DevnetError, FileSystem.FileSystem | Path.Path> =>
  fromManifest(self, manifest, { _tag: "attach", manifest }, "Devnet.layerAttach")

/**
 * Starts a private devnet for the same declaration as `manifest`: new processes, new ports, its own isolation.
 *
 * **When to use**
 *
 * Use when a test file moves time, reorganises blocks or otherwise changes a chain in ways that would disturb the
 * other files sharing a devnet.
 *
 * **Details**
 *
 * Each chain starts from the original devnet's baseline (the state file the manifest names), so setup does not run
 * again; process modules start fresh (their mode is `"isolated"`), and `OnReady` hooks run for the private devnet.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layerIsolated = <D extends Devnet.Any>(
  self: D,
  manifest: Manifest
): Layer.Layer<Services<D>, DevnetError.DevnetError, Requirements<D>> =>
  fromManifest(self, manifest, { _tag: "isolated", manifest }, "Devnet.layerIsolated")

const fromManifest = (self: Devnet.Any, manifest: Manifest, mode: Startup.Mode, span: string): never =>
  Layer.effectContext(
    Effect.suspend(() =>
      fingerprint(self) === manifest.fingerprint
        ? Startup.start(self, mode)
        : Effect.die(
          new Error(
            `devnet: the manifest of devnet "${manifest.devnet}" was produced from a different declaration than "${self.identifier}"; restart the run`
          )
        )
    ).pipe(
      Effect.map((started) => started.context),
      Effect.withSpan(span, { attributes: { "devnet.id": self.identifier } })
    )
  ) as never
