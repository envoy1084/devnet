/**
 * @since 0.0.1
 */
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Inspectable from "effect/Inspectable"
import * as Path from "effect/Path"
import * as PubSub from "effect/PubSub"
import * as Record from "effect/Record"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"

import type * as Chain from "../Chain.ts"
import * as DevnetError from "../DevnetError.ts"
import * as Isolation from "../Isolation.ts"
import * as Source from "../Source.ts"
import * as Tempo from "../Tempo.ts"
import { AttachedIsolation } from "./attachedIsolation.ts"
import { attachChain } from "./chainAttach.ts"
import { chainClock, makeClock } from "./chainClock.ts"
import { type RunningChain, startChain } from "./chainHandle.ts"
import { chainParticipant, feePayerParticipant } from "./chainParticipant.ts"
import { DataDir, defaultDataDir } from "./dataDir.ts"
import { type AnyDevnet, chainKey, devnetKey, isolationKey, moduleKey } from "./declaration.ts"
import { canonicalChain, fingerprint } from "./fingerprint.ts"
import { describe, type Manifest } from "./manifest.ts"
import { runCached } from "./moduleCache.ts"
import type {
  AnyProcessModule,
  AnySetupModule,
  ManifestEntry,
  ModuleInstance,
  ModuleRuntimeContext
} from "./moduleTypes.ts"
import { resolveChainIds } from "./names.ts"
import { ensurePrivateDirectory } from "./privateDirectory.ts"
import { runtimeOf } from "./setupModule.ts"
import { contractsOf, effectSurface, loadChain, type LoadedModule, type SetupEntry } from "./setupPipeline.ts"
import { makeStore, type SnapshotValue, type Store, type StoreChain } from "./snapshotStore.ts"

/** @internal */
export type Concurrency = number | "unbounded"

/**
 * How many chains and modules start at once. Unbounded by default; load control lowers it under a worker budget.
 *
 * @internal
 */
export const Concurrency: Context.Reference<Concurrency> = Context.Reference<Concurrency>(
  "devnet/Devnet/Concurrency",
  { defaultValue: () => "unbounded" }
)

/**
 * Observes the startup graph, for tests that assert ordering from events instead of timing, and for test hosts that
 * report where a slot's start hangs. A node runs once its `begin` event's effect completes, so a test host can hold
 * a node back (a slot's setups wait for the first slot's).
 *
 * @internal
 */
export type StartupObserver =
  | ((event: { readonly node: string; readonly phase: "begin" | "end" | "stop" }) => Effect.Effect<void>)
  | undefined

/** @internal */
export const StartupObserver: Context.Reference<StartupObserver> = Context.Reference<StartupObserver>(
  "devnet/Devnet/StartupObserver",
  { defaultValue: () => undefined }
)

const DevnetHandleTypeId = "~devnet/effect/Devnet/Handle"

/**
 * The modules behind a devnet handle, for the Promise facade's module fields.
 *
 * @internal
 */
export interface StartedModules {
  /** Process modules, and setup modules that have a `start` half. */
  readonly modules: ReadonlyArray<AnyProcessModule | AnySetupModule>
  readonly instances: ReadonlyMap<string, ModuleInstance>
  /** Each chain's loaded setup modules, by name, in dependency order. */
  readonly setup: ReadonlyMap<string, ReadonlyMap<string, LoadedModule>>
  /** Each chain's labelled contracts. */
  readonly contracts: ReadonlyMap<string, Readonly<Record<string, unknown>>>
}

const modulesByHandle = new WeakMap<object, StartedModules>()

const storesByHandle = new WeakMap<object, Store>()

/**
 * The snapshot store behind a devnet handle; `undefined` for a devnet without its own (attached to another process).
 *
 * @internal
 */
export const storeOf = (handle: object): Store | undefined => storesByHandle.get(handle)

const unsupportedIsolation = (
  devnet: string,
  method: string,
  engine?: { readonly chain: string; readonly name: string }
) =>
  new DevnetError.DevnetError({
    module: "Snapshot",
    method,
    reason: new DevnetError.Unsupported({
      capability: method,
      engine: engine === undefined
        ? `attached devnet "${devnet}"`
        : `${engine.name} (chain "${engine.chain}" has no snapshots; isolate tests per file)`
    })
  })

/**
 * The modules behind a devnet handle, for the Promise facade's module fields.
 *
 * @internal
 */
export const modulesOf = (handle: object): StartedModules =>
  modulesByHandle.get(handle) ?? { modules: [], instances: new Map(), setup: new Map(), contracts: new Map() }

const DevnetHandleProto = {
  ...Inspectable.BaseProto,
  [DevnetHandleTypeId]: DevnetHandleTypeId,
  toJSON(this: { readonly identifier: string; readonly chains: Readonly<Record<string, unknown>> }) {
    return { _id: "Devnet.Handle", identifier: this.identifier, chains: Object.keys(this.chains) }
  }
}

/**
 * A started devnet, as the layer and the manifest see it.
 *
 * @internal
 */
export interface Started {
  readonly handle: unknown
  readonly context: Context.Context<never>
  readonly chains: ReadonlyMap<string, RunningChain>
  readonly modules: ReadonlyMap<string, ModuleInstance>
  readonly directory: string
}

interface Node {
  readonly id: string
  readonly after: ReadonlyArray<string>
  readonly run: Effect.Effect<void, DevnetError.DevnetError, any>
}

const moduleFailed = (module: StartModule, cause: unknown) =>
  new DevnetError.DevnetError({
    module: "Devnet",
    method: "layer",
    reason: new DevnetError.ModuleFailed({ module: module.name, phase: "Start", cause })
  })

const moduleAttachFailed = (module: StartModule, cause: unknown) =>
  new DevnetError.DevnetError({
    module: "Devnet",
    method: "layerAttach",
    reason: new DevnetError.ModuleFailed({ module: module.name, phase: "Attach", cause })
  })

const notAttachable = (module: StartModule) =>
  new DevnetError.DevnetError({
    module: "Devnet",
    method: "layerAttach",
    reason: new DevnetError.Unsupported({
      capability: `attaching to module "${module.name}"`,
      engine: module.identifier
    })
  })

/** A module that runs in each process: a process module, or the `start` half of a setup module. */
interface StartModule {
  /** A setup module's `start` half adds its chain fields to the module's outputs, not to the chain handle. */
  readonly kind: "process" | "setup"
  readonly name: string
  readonly identifier: string
  readonly chains: ReadonlyArray<string>
  readonly dependsOn: ReadonlyArray<{ readonly name: string }>
  readonly start: (context: ModuleRuntimeContext) => Effect.Effect<ModuleInstance, DevnetError.DevnetError, any>
  readonly attach:
    | ((
      context: ModuleRuntimeContext,
      entries: Readonly<Record<string, ManifestEntry>>
    ) => Effect.Effect<ModuleInstance, DevnetError.DevnetError, Scope.Scope>)
    | undefined
  /** Where its manifest entry sits in the chain's module entry: the whole entry, or `start` for a setup module. */
  readonly entryOf: (entry: ManifestEntry | undefined) => ManifestEntry
}

const fromProcess = (module: AnyProcessModule): StartModule => ({
  kind: "process",
  name: module.name,
  identifier: module.identifier,
  chains: module.chains,
  dependsOn: module.dependsOn,
  start: module.start,
  attach: module.attach,
  entryOf: (entry) => entry ?? {}
})

const fromSetup = (module: AnySetupModule): StartModule | undefined => {
  const runtime = runtimeOf(module)
  const { attach, start } = runtime
  if (start === undefined) return undefined
  return {
    kind: "setup",
    name: module.name,
    identifier: module.identifier,
    chains: module.chains,
    dependsOn: module.dependsOn,
    start: (context) => start(context, runtime.options),
    attach: attach === undefined ? undefined : (context, entries) => attach(context, runtime.options, entries),
    entryOf: (entry) => (entry?.start ?? {}) as ManifestEntry
  }
}

const attachModule = (module: StartModule, context: ModuleRuntimeContext, manifest: Manifest) => {
  if (module.attach === undefined) return Effect.fail(notAttachable(module))
  const entries = Object.fromEntries(
    module.chains.map((chain) => [chain, module.entryOf(manifest.chains[chain]?.modules[module.name])])
  )
  return module.attach(context, entries).pipe(Effect.mapError((cause) => moduleAttachFailed(module, cause)))
}

/**
 * How a devnet comes up: started here, a private copy started here, or attached to one another process runs.
 *
 * @internal
 */
export type Mode =
  | { readonly _tag: "start" }
  | { readonly _tag: "isolated"; readonly manifest: Manifest }
  | { readonly _tag: "attach"; readonly manifest: Manifest }

const isolatedState = (mode: Mode, chain: string): string | undefined =>
  mode._tag === "isolated" ? mode.manifest.chains[chain]?.state : undefined

/**
 * Starts a devnet in the current scope: chains after their parents, process modules after their chains and
 * dependencies, everything else at once. The first failure interrupts the rest, and every started process stops with
 * the scope, in reverse dependency order.
 *
 * @internal
 */
export const start = Effect.fnUntraced(function*(devnet: AnyDevnet, mode: Mode) {
  const identifier: string = devnet.identifier
  // Read once, so every chain, and every restart of one, starts at the same time.
  const genesisTimestamp = devnet.options.genesisTimestamp === "now"
    ? BigInt(Math.floor((yield* Clock.currentTimeMillis) / 1000))
    : devnet.options.genesisTimestamp
  const declarations = Record.map(
    devnet.chains as Record.ReadonlyRecord<string, AnyDevnet["chains"][string]>,
    (declaration) =>
      genesisTimestamp === undefined || declaration.source._tag !== "Empty" ||
        declaration.source.timestamp !== undefined
        ? declaration
        : { ...declaration, source: Source.empty({ timestamp: genesisTimestamp, number: declaration.source.number }) }
  )
  const names = Object.keys(declarations)
  const allModules = devnet.modules as ReadonlyArray<AnyProcessModule | AnySetupModule>
  const setupModules = allModules.filter((module): module is AnySetupModule => module._tag === "SetupModule")
  const modules: ReadonlyArray<StartModule> = allModules.flatMap((module) => {
    const started = module._tag === "ProcessModule" ? fromProcess(module) : fromSetup(module)
    return started === undefined ? [] : [started]
  })
  const ids = resolveChainIds(declarations)
  const parents = new Set(names.map((name) => declarations[name]!.parent).filter((parent) => parent !== undefined))

  const layerScope = yield* Effect.scope
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dataDir = yield* DataDir
  // The default lives in the shared temp directory, so it must be this user's alone; a chosen one is the caller's.
  if (dataDir === defaultDataDir()) yield* Effect.sync(() => ensurePrivateDirectory(dataDir))
  else yield* fs.makeDirectory(dataDir, { recursive: true }).pipe(Effect.orDie)
  const directory = yield* fs.makeTempDirectoryScoped({ directory: dataDir, prefix: `${identifier}-` }).pipe(
    Effect.orDie
  )
  const registry = yield* Isolation.make
  const invalidations = yield* registry.subscribe

  const chains = new Map<string, RunningChain>()
  const instances = new Map<string, ModuleInstance>()
  const loaded = new Map<string, ReadonlyMap<string, LoadedModule>>()
  const setupEntries = new Map<string, ReadonlyMap<string, SetupEntry>>()
  // Helpers of Promise setups run with the layer's services, but never in its scope.
  const layerServices = Context.omit(Scope.Scope)(yield* Effect.context<never>())
  const chainHandle = (name: string): Chain.Handle => {
    const running = chains.get(name)
    if (running === undefined) throw new Error(`devnet: chain "${name}" is not started`)
    return running.handle
  }

  const chainNodes: ReadonlyArray<Node> = names.map((name) => {
    const declaration = declarations[name]!
    return {
      id: `chain:${name}`,
      after: declaration.parent === undefined ? [] : [`chain:${declaration.parent}`],
      run: Effect.gen(function*() {
        const parentChainId = declaration.parent === undefined ? undefined : chainHandle(declaration.parent).chainId
        const running = mode._tag === "attach"
          ? yield* attachChain({
            devnet: identifier,
            name,
            declaration,
            entry: mode.manifest.chains[name]!,
            anvil: mode.manifest.anvil,
            parentChainId,
            isParent: parents.has(name)
          })
          : yield* startChain({
            devnet: identifier,
            name,
            // An isolated copy starts from the original's baseline, so setup does not run again.
            declaration: isolatedState(mode, name) === undefined
              ? declaration
              : { ...declaration, source: Source.state(isolatedState(mode, name)!) },
            chainId: ids[name],
            parentChainId,
            isParent: parents.has(name),
            directory: path.join(directory, name),
            options: devnet.options,
            onInvalidate: (cause) => registry.invalidate({ chain: name, cause })
          })
        chains.set(name, running)
      })
    }
  })

  const setupChains = names.filter((name) => setupModules.some((module) => module.chains.includes(name)))
  const setupNodes: ReadonlyArray<Node> = setupChains.map((name) => ({
    id: `setup:${name}`,
    after: [`chain:${name}`],
    run: Effect.gen(function*() {
      const handle = chainHandle(name)
      const declaration = declarations[name]!
      const run = {
        handle,
        chain: { name, chainId: handle.chainId, family: handle.family, forked: Source.isFork(declaration.source) },
        interval: declaration.timestampInterval,
        services: layerServices
      }
      if (mode._tag === "start") {
        const source = declaration.source
        const result = yield* runCached(setupModules, run, {
          kind: devnet.options.cache?.kind ?? "accounts",
          fingerprint: { chain: canonicalChain(declaration, handle.chainId), accounts: devnet.options.accounts },
          anvil: chains.get(name)!.anvil,
          // A fork is pinned by a non-negative block or a transaction; a negative block counts back from the moving head.
          // A layer recorded at an earlier wall clock would take a "now" devnet back to that time.
          cacheable: devnet.options.genesisTimestamp !== "now" && (!Source.isFork(source) ||
            source.transactionHash !== undefined ||
            (source.blockNumber !== undefined && source.blockNumber >= BigInt(0)))
        })
        setupEntries.set(name, result.entries)
        loaded.set(name, result.loaded)
        return
      }
      // A worker or an isolated copy: the chain already has the modules' state; only their outputs are loaded.
      const manifestModules = mode.manifest.chains[name]?.modules ?? {}
      const entries = new Map<string, SetupEntry>()
      for (const module of setupModules) {
        const entry = manifestModules[module.name]?.setup as SetupEntry | undefined
        if (module.chains.includes(name) && entry !== undefined) entries.set(module.name, entry)
      }
      setupEntries.set(name, entries)
      loaded.set(name, yield* loadChain(setupModules, run, (module) => entries.get(module)))
    })
  }))
  const startNodes = new Set(modules.map((module) => `module:${module.name}`))

  const moduleNodes: ReadonlyArray<Node> = modules.map((module) => ({
    id: `module:${module.name}`,
    after: [
      ...module.chains.map((chain) => `chain:${chain}`),
      ...module.chains.filter((chain) => setupChains.includes(chain)).map((chain) => `setup:${chain}`),
      ...module.dependsOn.map((dependency) => `module:${dependency.name}`).filter((node) => startNodes.has(node))
    ],
    run: Effect.gen(function*() {
      const moduleDirectory = path.join(directory, `module-${module.name}`)
      yield* fs.makeDirectory(moduleDirectory, { recursive: true }).pipe(Effect.orDie)
      const context: ModuleRuntimeContext = {
        devnet: identifier,
        mode: mode._tag,
        chains: module.chains,
        chain: chainHandle,
        dependency: (name) => {
          const instance = instances.get(name)
          if (instance === undefined) throw new Error(`devnet: module "${name}" is not started`)
          return instance
        },
        outputs: (name, chain) => {
          const outputs = loaded.get(chain)?.get(name)
          if (outputs === undefined) throw new Error(`devnet: module "${name}" has no outputs on chain "${chain}"`)
          return effectSurface(outputs, chainHandle(chain).client)
        },
        directory: moduleDirectory,
        isolation: registry
      }
      const instance = yield* (mode._tag === "attach"
        ? attachModule(module, context, mode.manifest)
        : module.start(context).pipe(Effect.mapError((cause) => moduleFailed(module, cause)))).pipe(
          Effect.annotateLogs({ devnet: identifier, module: module.name })
        )
      instances.set(module.name, instance)
    })
  }))

  const nodes = [...chainNodes, ...setupNodes, ...moduleNodes]
  const done = new Map<string, Deferred.Deferred<void>>()
  for (const node of nodes) done.set(node.id, yield* Deferred.make<void>())
  const observe = yield* StartupObserver
  const concurrency = yield* Concurrency
  yield* Effect.forEach(nodes, (node) =>
    Effect.gen(function*() {
      for (const predecessor of node.after) yield* Deferred.await(done.get(predecessor)!)
      // Forked only now, after its predecessors: a scope closes its children in reverse order, so this node stops
      // before the nodes it depends on.
      const scope = yield* Scope.fork(layerScope)
      if (observe !== undefined) {
        // The scope's first finalizer runs last, once the node's processes have stopped.
        yield* Scope.addFinalizer(scope, observe({ node: node.id, phase: "stop" }))
        yield* observe({ node: node.id, phase: "begin" })
      }
      yield* node.run.pipe(
        Effect.provideService(Scope.Scope, scope),
        Effect.withSpan(`Devnet.start ${node.id}`, { attributes: { "devnet.id": identifier } })
      )
      if (observe !== undefined) yield* observe({ node: node.id, phase: "end" })
      yield* Deferred.succeed(done.get(node.id)!, undefined)
    }), { concurrency, discard: true })

  // A setup may have moved one chain's clock: before the baseline, every chain catches up with the latest one, so
  // the devnet clock starts aligned.
  if (mode._tag === "start" && setupChains.length > 0 && names.length > 1) {
    const heads = yield* Effect.forEach(
      names,
      (name) => Effect.map(chainHandle(name).use((client) => client.getBlock()), (block) => block.timestamp),
      { concurrency: "unbounded" }
    )
    const latest = heads.reduce((max, head) => (head > max ? head : max))
    yield* Effect.forEach(names, (name, index) =>
      heads[index]! < latest
        ? chainHandle(name).use((client) =>
          client.request({ method: "evm_mine", params: [{ timestamp: Number(latest) }] } as never)
        )
        : Effect.void, { concurrency: "unbounded", discard: true })
  }

  const attached = mode._tag === "attach" ? yield* AttachedIsolation : undefined
  const isolatesChains = attached === undefined || attached._tag === "Chains"
  // Participants register in declaration order once everything is up, so snapshots happen in a stable order.
  const storeChains: Array<StoreChain> = []
  if (isolatesChains) {
    for (const name of names) {
      const declaration = declarations[name]!
      const chainHandle = chains.get(name)!.handle
      const participant = chainParticipant(chainHandle, declaration.timestampInterval)
      yield* registry.register(participant)
      if (declaration.family === "tempo") yield* registry.register(feePayerParticipant(chainHandle))
      storeChains.push({ name, handle: chainHandle, declaration, participant })
    }
  }
  for (const module of modules) {
    for (const participant of instances.get(module.name)!.participants ?? []) yield* registry.register(participant)
  }

  // A chain on an engine without snapshots (the real Tempo node, Nitro) leaves the devnet without a snapshot store.
  const engineChain = names
    .map((name) => ({ chain: name, name: declarations[name]!.backend?.engine ?? "anvil" }))
    .find((engine) => engine.name !== "anvil")
  const store = !isolatesChains || engineChain !== undefined
    ? undefined
    : yield* makeStore({
      devnet: identifier,
      registry,
      chains: storeChains,
      baselineKind: devnet.options.cache?.kind ?? "accounts"
    })
  const isolationOf = (method: string) =>
    store === undefined
      ? Effect.fail(unsupportedIsolation(identifier, method, isolatesChains ? engineChain : undefined))
      : undefined

  const contracts = new Map<string, Readonly<Record<string, unknown>>>()
  for (const [name, modulesOnChain] of loaded) contracts.set(name, yield* contractsOf(name, modulesOnChain))

  // One clock for every chain; a chain's own `clock` is its view of it, so their moves queue together.
  const clock = makeClock(
    names.map((name) => ({
      name,
      handle: chains.get(name)!.handle,
      interval: declarations[name]!.timestampInterval
    }))
  )

  // Fold module fields into the chain handles; the keyed chain services are the folded handles.
  const services: Record<string, Chain.Handle> = {}
  for (const name of names) {
    const base = chains.get(name)!.handle
    const fields: Record<string, unknown> = {
      contracts: contracts.get(name) ?? {},
      clock: chainClock(clock, name),
      ...(attached?._tag === "Owner"
        ? { snapshot: attached.snapshot(name), revert: attached.revert }
        : {
          snapshot: isolationOf("snapshot") ?? store!.take([`chain/${name}`]),
          revert: (snapshot: SnapshotValue) => isolationOf("revert") ?? store!.revert(snapshot)
        })
    }
    if (base.family === "tempo") fields.tempo = Tempo.verbs(base as Tempo.TempoChain)
    for (const outputs of loaded.get(name)?.values() ?? []) {
      const started = modules.find((module) => module.kind === "setup" && module.name === outputs.name)
      fields[outputs.name] = {
        ...effectSurface(outputs, base.client),
        ...(started === undefined ? {} : instances.get(started.name)!.chain?.(name))
      }
    }
    for (const module of modules) {
      if (!module.chains.includes(name) || module.kind === "setup") continue
      for (const [key, value] of Object.entries(instances.get(module.name)!.chain?.(name) ?? {})) {
        if (key in base || key in fields) {
          return yield* Effect.die(
            new Error(`devnet: module "${module.name}" adds "${key}" to chain "${name}", which already has it`)
          )
        }
        fields[key] = value
      }
    }
    services[name] = Object.assign(Object.create(Object.getPrototypeOf(base)), base, fields)
  }

  // What workers need of each module on a chain: a setup module's stored data and its `start` half's entry.
  const moduleEntries = (chain: string): Record<string, ManifestEntry> => {
    const entries: Record<string, ManifestEntry> = {}
    for (const [name, entry] of setupEntries.get(chain) ?? []) entries[name] = { setup: entry }
    for (const module of modules) {
      if (!module.chains.includes(chain)) continue
      const own = instances.get(module.name)?.manifest?.(chain)
      if (own === undefined) continue
      entries[module.name] = module.kind === "setup" ? { ...entries[module.name], start: own } : own
    }
    return entries
  }

  const handles = names.map((name) => services[name]!)
  const moduleLogs = [...instances.values()].flatMap((instance) => instance.logs === undefined ? [] : [instance.logs])
  const handle = Object.assign(Object.create(DevnetHandleProto), {
    identifier,
    chains: services,
    ...services,
    accounts: handles[0]?.accounts ?? [],
    logs: Stream.mergeAll([...handles.map((chain) => chain.logs), ...moduleLogs], { concurrency: "unbounded" }),
    status: Effect.all(Object.fromEntries(names.map((name) => [name, services[name]!.status]))),
    restart: (options?: { readonly chain?: string | undefined }) =>
      Effect.forEach(
        options?.chain === undefined ? handles : [services[options.chain]!],
        (chain) => chain.restart,
        { discard: true }
      ),
    isolation: registry,
    ...(attached?._tag === "Owner"
      ? { snapshot: attached.snapshot(undefined), revert: attached.revert, reset: attached.reset }
      : {
        snapshot: isolationOf("snapshot") ?? store!.take(),
        revert: (snapshot: SnapshotValue) => isolationOf("revert") ?? store!.revert(snapshot),
        reset: isolationOf("reset") ?? store!.reset
      }),
    clock,
    manifest: describe({
      ...(store === undefined ? {} : {
        state: (chain: string) =>
          store.baselineFile(chain, path.join(directory, "baseline")).pipe(
            Effect.map((file) => file.path),
            Effect.provideService(FileSystem.FileSystem, fs),
            Effect.provideService(Path.Path, path)
          )
      }),
      identifier,
      fingerprint: fingerprint(devnet),
      order: names,
      chains,
      modules: (chain) => moduleEntries(chain)
    })
  })

  // Members modules add to the devnet handle itself (a reserved name, such as `relayer`).
  for (const instance of instances.values()) {
    for (const [key, value] of Object.entries(instance.devnet?.() ?? {})) {
      if (key in handle) {
        return yield* Effect.die(new Error(`devnet: a module adds "${key}" to the devnet, which already has it`))
      }
      handle[key] = value
    }
  }

  modulesByHandle.set(handle, {
    modules: allModules.filter((module) => modules.some((started) => started.name === module.name)),
    instances,
    setup: loaded,
    contracts
  })
  if (store !== undefined) storesByHandle.set(handle, store)

  let context = Context.makeUnsafe<never>(
    new Map<string, unknown>([
      [devnetKey(identifier), handle],
      [isolationKey(identifier), registry],
      ...names.map((name) => [chainKey(identifier, name), services[name]] as const),
      ...[...loaded].flatMap(([chain, modulesOnChain]) =>
        [...modulesOnChain.keys()].map((module) =>
          [
            moduleKey(identifier, chain, module),
            (services[chain] as unknown as Record<string, unknown>)[module]
          ] as const
        )
      )
    ])
  )
  for (const instance of instances.values()) {
    if (instance.services !== undefined) context = Context.merge(context, instance.services)
  }

  // An attached devnet's isolation belongs to the process that started it: its hooks run there. A devnet without
  // snapshots has no baseline to come back to.
  if (store === undefined) return { handle, context, chains, modules: instances, directory } satisfies Started
  // Isolating attached chains: the baseline is the state they were attached in; their nodes never restart here.
  if (mode._tag === "attach") {
    yield* store.establishBaseline
    return { handle, context, chains, modules: instances, directory } satisfies Started
  }
  const hooks = yield* Isolation.OnReady
  const runHooks = Effect.forEach(hooks, (hook) => hook(registry), { discard: true })
  yield* runHooks
  // The baseline is the state after the hooks: `reset` comes back to it.
  yield* store!.establishBaseline
  // After startup, a failing hook cannot fail the layer any more: it is logged, and the next invalidation retries.
  // A restart or crash loses every snapshot, so the baseline is taken again after the hooks.
  yield* Effect.forkIn(
    Effect.forever(
      PubSub.take(invalidations).pipe(
        Effect.andThen(store!.invalidate),
        Effect.andThen(runHooks),
        Effect.andThen(store!.establishBaseline),
        Effect.catchCause((cause) => Effect.logError("devnet: an OnReady hook failed after an invalidation", cause))
      )
    ),
    layerScope
  )

  return { handle, context, chains, modules: instances, directory } satisfies Started
})
