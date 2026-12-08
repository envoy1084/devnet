/**
 * @since 0.0.1
 */
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Inspectable from "effect/Inspectable"
import * as Path from "effect/Path"
import * as PubSub from "effect/PubSub"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"

import type * as Chain from "../Chain.ts"
import * as DevnetError from "../DevnetError.ts"
import * as Isolation from "../Isolation.ts"
import * as Source from "../Source.ts"
import { attachChain } from "./chainAttach.ts"
import { makeClock } from "./chainClock.ts"
import { type RunningChain, startChain } from "./chainHandle.ts"
import { chainParticipant } from "./chainParticipant.ts"
import { DataDir } from "./dataDir.ts"
import { type AnyDevnet, chainKey, devnetKey, isolationKey } from "./declaration.ts"
import { fingerprint } from "./fingerprint.ts"
import { describe, type Manifest } from "./manifest.ts"
import type { AnyProcessModule, ModuleInstance, ModuleRuntimeContext } from "./moduleTypes.ts"
import { resolveChainIds } from "./names.ts"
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
 * Observes the startup graph, for tests that assert ordering from events instead of timing.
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

const modulesByHandle = new WeakMap<object, {
  readonly modules: ReadonlyArray<AnyProcessModule>
  readonly instances: ReadonlyMap<string, ModuleInstance>
}>()

const storesByHandle = new WeakMap<object, Store>()

/**
 * The snapshot store behind a devnet handle; `undefined` for an attached devnet.
 *
 * @internal
 */
export const storeOf = (handle: object): Store | undefined => storesByHandle.get(handle)

const unsupportedIsolation = (devnet: string, method: string) =>
  new DevnetError.DevnetError({
    module: "Snapshot",
    method,
    reason: new DevnetError.Unsupported({ capability: method, engine: `attached devnet "${devnet}"` })
  })

/**
 * The process modules and their instances behind a devnet handle, for the Promise facade's module fields.
 *
 * @internal
 */
export const modulesOf = (handle: object) => modulesByHandle.get(handle) ?? { modules: [], instances: new Map() }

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

const moduleFailed = (module: AnyProcessModule, cause: unknown) =>
  new DevnetError.DevnetError({
    module: "Devnet",
    method: "layer",
    reason: new DevnetError.ModuleFailed({ module: module.name, phase: "Start", cause })
  })

const moduleAttachFailed = (module: AnyProcessModule, cause: unknown) =>
  new DevnetError.DevnetError({
    module: "Devnet",
    method: "layerAttach",
    reason: new DevnetError.ModuleFailed({ module: module.name, phase: "Attach", cause })
  })

const notAttachable = (module: AnyProcessModule) =>
  new DevnetError.DevnetError({
    module: "Devnet",
    method: "layerAttach",
    reason: new DevnetError.Unsupported({
      capability: `attaching to module "${module.name}"`,
      engine: module.identifier
    })
  })

const attachModule = (module: AnyProcessModule, context: ModuleRuntimeContext, manifest: Manifest) => {
  if (module.attach === undefined) return Effect.fail(notAttachable(module))
  const entries = Object.fromEntries(
    module.chains.map((chain) => [chain, manifest.chains[chain]?.modules[module.name] ?? {}])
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

const unsupportedSetupModules = (devnet: AnyDevnet) =>
  new DevnetError.DevnetError({
    module: "Devnet",
    method: "layer",
    reason: new DevnetError.Unsupported({
      capability: `setup modules (${
        devnet.modules.filter((module: { readonly _tag: string }) => module._tag === "SetupModule")
          .map((module: { readonly name: string }) => module.name).join(", ")
      })`,
      engine: "devnet 0.0.1"
    })
  })

/**
 * Starts a devnet in the current scope: chains after their parents, process modules after their chains and
 * dependencies, everything else at once. The first failure interrupts the rest, and every started process stops with
 * the scope, in reverse dependency order.
 *
 * @internal
 */
export const start = Effect.fnUntraced(function*(devnet: AnyDevnet, mode: Mode) {
  if (devnet.modules.some((module: { readonly _tag: string }) => module._tag === "SetupModule")) {
    return yield* unsupportedSetupModules(devnet)
  }
  const identifier: string = devnet.identifier
  const declarations = devnet.chains as Readonly<Record<string, AnyDevnet["chains"][string]>>
  const names = Object.keys(declarations)
  const modules = devnet.modules as ReadonlyArray<AnyProcessModule>
  const ids = resolveChainIds(declarations)
  const parents = new Set(names.map((name) => declarations[name]!.parent).filter((parent) => parent !== undefined))

  const layerScope = yield* Effect.scope
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const dataDir = yield* DataDir
  yield* fs.makeDirectory(dataDir, { recursive: true }).pipe(Effect.orDie)
  const directory = yield* fs.makeTempDirectoryScoped({ directory: dataDir, prefix: `${identifier}-` }).pipe(
    Effect.orDie
  )
  const registry = yield* Isolation.make
  const invalidations = yield* registry.subscribe

  const chains = new Map<string, RunningChain>()
  const instances = new Map<string, ModuleInstance>()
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

  const moduleNodes: ReadonlyArray<Node> = modules.map((module) => ({
    id: `module:${module.name}`,
    after: [
      ...module.chains.map((chain) => `chain:${chain}`),
      ...module.dependsOn.map((dependency) => `module:${dependency.name}`)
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
          throw new Error(`devnet: module "${name}" has no outputs on chain "${chain}"`)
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

  const nodes = [...chainNodes, ...moduleNodes]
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

  // Participants register in declaration order once everything is up, so snapshots happen in a stable order.
  const storeChains: Array<StoreChain> = []
  if (mode._tag !== "attach") {
    for (const name of names) {
      const declaration = declarations[name]!
      const chainHandle = chains.get(name)!.handle
      const participant = chainParticipant(chainHandle, declaration.timestampInterval)
      yield* registry.register(participant)
      storeChains.push({ name, handle: chainHandle, declaration, participant })
    }
  }
  for (const module of modules) {
    for (const participant of instances.get(module.name)!.participants ?? []) yield* registry.register(participant)
  }

  const store = mode._tag === "attach"
    ? undefined
    : yield* makeStore({ devnet: identifier, registry, chains: storeChains })
  const isolationOf = (method: string) =>
    store === undefined ? Effect.fail(unsupportedIsolation(identifier, method)) : undefined

  // Fold module fields into the chain handles; the keyed chain services are the folded handles.
  const services: Record<string, Chain.Handle> = {}
  for (const name of names) {
    const base = chains.get(name)!.handle
    const fields: Record<string, unknown> = {
      contracts: {},
      snapshot: isolationOf("snapshot") ?? store!.take([`chain/${name}`]),
      revert: (snapshot: SnapshotValue) => isolationOf("revert") ?? store!.revert(snapshot)
    }
    for (const module of modules) {
      if (!module.chains.includes(name)) continue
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
    snapshot: isolationOf("snapshot") ?? store!.take(),
    revert: (snapshot: SnapshotValue) => isolationOf("revert") ?? store!.revert(snapshot),
    reset: isolationOf("reset") ?? store!.reset,
    clock: makeClock(
      names.map((name) => ({
        name,
        handle: services[name]!,
        interval: declarations[name]!.timestampInterval
      }))
    ),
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
      modules,
      instances
    })
  })

  modulesByHandle.set(handle, { modules, instances })
  if (store !== undefined) storesByHandle.set(handle, store)

  let context = Context.makeUnsafe<never>(
    new Map<string, unknown>([
      [devnetKey(identifier), handle],
      [isolationKey(identifier), registry],
      ...names.map((name) => [chainKey(identifier, name), services[name]] as const)
    ])
  )
  for (const instance of instances.values()) {
    if (instance.services !== undefined) context = Context.merge(context, instance.services)
  }

  // An attached devnet's isolation belongs to the process that started it: its hooks run there.
  if (mode._tag === "attach") return { handle, context, chains, modules: instances, directory } satisfies Started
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
