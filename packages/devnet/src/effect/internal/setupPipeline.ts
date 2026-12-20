/**
 * Setup modules on a running chain: run each `setup` in dependency order, store its data, and load the data back
 * into outputs (`expose`) in every process.
 *
 * @since 0.0.1
 */
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import type * as Path from "effect/Path"
import type { Abi, Client } from "viem"

import type * as Chain from "../Chain.ts"
import type * as ContractRef from "../ContractRef.ts"
import * as DevnetError from "../DevnetError.ts"
import { request, use } from "./chainUse.ts"
import { deployerOf } from "./deployer.ts"
import { decode, encode, invalidPath, rehydrate } from "./moduleData.ts"
import type { AnySetupModule, ModuleRunner } from "./moduleTypes.ts"
import * as SetupContext from "./setupContext.ts"
import type { SetupChain } from "./setupContextTypes.ts"
import { runtimeOf } from "./setupModule.ts"

/**
 * What a setup module left on one chain: its data in stored form and the inputs its setup read. It travels in the
 * manifest and the module cache.
 *
 * @internal
 */
export interface SetupEntry {
  readonly data: unknown
  readonly abis: Readonly<Record<string, Abi>>
  readonly inputs: ReadonlyArray<SetupContext.RecordedInput>
}

/**
 * A setup module loaded on one chain: its rehydrated data, its helpers as `expose` returned them, and its contracts.
 *
 * @internal
 */
export interface LoadedModule {
  readonly name: string
  readonly data: unknown
  readonly api: Readonly<Record<string, unknown>>
  readonly contracts: ReadonlyArray<{ readonly ref: ContractRef.ContractRef; readonly contract: unknown }>
}

const failed = (module: string, chain: string, phase: "Setup" | "Load" | "Expose", cause: unknown) =>
  new DevnetError.DevnetError({
    module: "Devnet",
    method: "layer",
    chain,
    reason: new DevnetError.ModuleFailed({ module, chain, phase, cause })
  })

/**
 * The setup modules enabled on `chain`, dependencies first, otherwise in declaration order.
 *
 * @internal
 */
export const orderOn = (modules: ReadonlyArray<AnySetupModule>, chain: string): ReadonlyArray<AnySetupModule> => {
  const on = modules.filter((module) => module.chains.includes(chain))
  const byName = new Map(on.map((module) => [module.name, module]))
  const ordered: Array<AnySetupModule> = []
  const visit = (module: AnySetupModule) => {
    if (ordered.includes(module)) return
    for (const dependency of module.dependsOn) {
      const target = byName.get(dependency.name)
      if (target !== undefined) visit(target)
    }
    ordered.push(module)
  }
  on.forEach(visit)
  return ordered
}

const isPromiseLike = (u: unknown): u is PromiseLike<unknown> =>
  typeof u === "object" && u !== null && typeof (u as { readonly then?: unknown }).then === "function"

/**
 * A loaded module as the Effect handle shows it: its data, and its helpers, each called when called. An effect it
 * returns is returned as is, a Promise becomes an effect that waits for it, and a plain value is returned as is, so
 * a selector stays a plain function.
 *
 * @internal
 */
export const effectSurface = (loaded: LoadedModule, client: Client): Record<string, unknown> => {
  const helpers = Object.fromEntries(
    Object.entries(loaded.api).map(([key, value]) => [
      key,
      typeof value !== "function" ? value : (...args: ReadonlyArray<unknown>) => {
        // Only the result tells a selector from an async helper, so the helper runs now, not when the effect runs.
        const result: unknown = value(...args)
        if (Effect.isEffect(result) || !isPromiseLike(result)) return result
        // The effect may run late, or never: the rejection is handled here and reported when it runs.
        const settled = Promise.resolve(result)
        settled.catch(() => undefined)
        return use(client, () => settled, `${loaded.name}.${key}`)
      }
    ])
  )
  return { ...(loaded.data as object), ...helpers }
}

/**
 * A loaded module as the Promise handle shows it: its data, and each helper returning an effect run by `run`.
 *
 * @internal
 */
export const promiseSurface = (loaded: LoadedModule, run: ModuleRunner): Record<string, unknown> => {
  const helpers = Object.fromEntries(
    Object.entries(loaded.api).map(([key, value]) => [
      key,
      typeof value !== "function" ? value : (...args: ReadonlyArray<unknown>) => {
        const result: unknown = value(...args)
        return Effect.isEffect(result) ? run(result as Effect.Effect<unknown, unknown>) : result
      }
    ])
  )
  return { ...(loaded.data as object), ...helpers }
}

/**
 * A chain that setup modules run or load on.
 *
 * @internal
 */
export interface ChainRun {
  readonly handle: Chain.Handle
  readonly chain: SetupChain
  readonly interval: number | "wall-clock"
  /** The services setup's effects and helpers run with. */
  readonly services: Context.Context<never>
}

// A module's view of its dependencies, in the style of its own setup.
const dependencyOutputs = (
  module: AnySetupModule,
  loaded: ReadonlyMap<string, LoadedModule>,
  run: ChainRun
): Record<string, unknown> => {
  const promiseRunner: ModuleRunner = (effect, options) =>
    Effect.runPromiseWith(run.services)(effect, { signal: options?.signal })
  const outputs: Record<string, unknown> = {}
  for (const dependency of module.dependsOn) {
    const target = loaded.get(dependency.name)
    if (target === undefined) continue
    outputs[dependency.name] = runtimeOf(module).flavor === "promise"
      ? promiseSurface(target, promiseRunner)
      : effectSurface(target, run.handle.client)
  }
  return outputs
}

/**
 * Loads a module's stored data on a chain and runs its `expose`.
 *
 * @internal
 */
export const load = (
  module: AnySetupModule,
  entry: SetupEntry,
  loaded: ReadonlyMap<string, LoadedModule>,
  run: ChainRun
): Effect.Effect<LoadedModule, DevnetError.DevnetError> =>
  Effect.gen(function*() {
    const runtime = runtimeOf(module)
    const rehydrated = yield* Effect.try({
      try: () => rehydrate(decode(entry), run.handle.client),
      catch: (cause) => failed(module.name, run.chain.name, "Load", cause)
    })
    const exposeContext = {
      chain: run.chain,
      client: run.handle.client,
      accounts: { deployer: deployerOf(module.name), dev: run.handle.accounts },
      modules: dependencyOutputs(module, loaded, run)
    }
    const api = runtime.expose === undefined ? {} : yield* Effect.try({
      try: () => runtime.expose!(exposeContext, rehydrated.data, runtime.options) as Record<string, unknown>,
      catch: (cause) => failed(module.name, run.chain.name, "Expose", cause)
    })
    return {
      name: module.name,
      data: rehydrated.data,
      api: api ?? {},
      contracts: [...rehydrated.contracts].map(([ref, contract]) => ({ ref, contract }))
    }
  })

// Sync sends never wait in manual mining mode: setup runs with automine on, and the chain's mode comes back after.
const withAutomine = Effect.fnUntraced(function*<A, E, R>(handle: Chain.Handle, effect: Effect.Effect<A, E, R>) {
  const automine = yield* request<boolean>(handle.client, "anvil_getAutomine")
  const interval = yield* request<number | null>(handle.client, "anvil_getIntervalMining")
  yield* request(handle.client, "evm_setAutomine", [true])
  if (interval !== null && interval !== 0) yield* request(handle.client, "evm_setIntervalMining", [0])
  const exit = yield* Effect.exit(effect)
  yield* request(handle.client, "evm_setAutomine", [automine])
  if (interval !== null && interval !== 0) yield* request(handle.client, "evm_setIntervalMining", [interval])
  return yield* exit
})

const runSetup = (
  module: AnySetupModule,
  loaded: ReadonlyMap<string, LoadedModule>,
  run: ChainRun,
  ensureFactory: Effect.Effect<void, DevnetError.DevnetError>
): Effect.Effect<SetupEntry, DevnetError.DevnetError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function*() {
    const runtime = runtimeOf(module)
    const { context, recorded } = yield* SetupContext.make({
      module: module.name,
      handle: run.handle,
      chain: run.chain,
      interval: run.interval,
      modules: dependencyOutputs(module, loaded, run),
      ensureFactory
    })
    const fail = (cause: unknown) => failed(module.name, run.chain.name, "Setup", cause)
    const data = yield* (runtime.flavor === "effect"
      ? (runtime.setup(context, runtime.options) as Effect.Effect<unknown, unknown>).pipe(Effect.mapError(fail))
      : Effect.tryPromise({
        try: (signal) => {
          const ctx = SetupContext.toPromiseContext(context, run.services, signal, module.name)
          const result = runtime.setup(ctx, runtime.options)
          return Effect.isEffect(result)
            ? Effect.runPromiseWith(run.services)(result as Effect.Effect<unknown, unknown>, { signal })
            : Promise.resolve(result)
        },
        catch: fail
      }))
    const invalid = invalidPath(data)
    if (invalid !== undefined) return yield* fail(new Error(`setup returns data that cannot be stored: ${invalid}`))
    return { ...encode(data), inputs: recorded() }
  }).pipe(
    Effect.withSpan("SetupModule.setup", { attributes: { module: module.name, chain: run.chain.name } }),
    Effect.annotateLogs({ module: module.name, chain: run.chain.name })
  )

/**
 * Runs the setup modules of one chain, in dependency order, with automine on: each one's setup, then its load, so
 * the next one sees its outputs.
 *
 * @internal
 */
export const runChain = Effect.fnUntraced(function*(
  modules: ReadonlyArray<AnySetupModule>,
  run: ChainRun,
  options?: {
    /** Stored entries to load instead of running setup (cache hits), by module name. */
    readonly cached?: ReadonlyMap<string, SetupEntry> | undefined
    /** Called after each module's setup, with its entry (the cache writes its layer there). */
    readonly onSetup?:
      | ((module: AnySetupModule, entry: SetupEntry) => Effect.Effect<void, DevnetError.DevnetError>)
      | undefined
  }
) {
  const ensureFactory = yield* Effect.cached(SetupContext.ensureCreate2Factory(run.handle))
  const loaded = new Map<string, LoadedModule>()
  const entries = new Map<string, SetupEntry>()
  yield* withAutomine(
    run.handle,
    Effect.forEach(orderOn(modules, run.chain.name), (module) =>
      Effect.gen(function*() {
        const hit = options?.cached?.get(module.name)
        const entry = hit ?? (yield* runSetup(module, loaded, run, ensureFactory))
        if (hit === undefined && options?.onSetup !== undefined) yield* options.onSetup(module, entry)
        entries.set(module.name, entry)
        loaded.set(module.name, yield* load(module, entry, loaded, run))
      }), { discard: true })
  )
  return { entries, loaded }
})

/**
 * Loads stored entries (from a manifest) on one chain, in dependency order, without running any setup.
 *
 * @internal
 */
export const loadChain = Effect.fnUntraced(function*(
  modules: ReadonlyArray<AnySetupModule>,
  run: ChainRun,
  entryOf: (module: string) => SetupEntry | undefined
) {
  const loaded = new Map<string, LoadedModule>()
  for (const module of orderOn(modules, run.chain.name)) {
    const entry = entryOf(module.name)
    if (entry === undefined) {
      return yield* failed(module.name, run.chain.name, "Load", new Error("the manifest has no entry for it"))
    }
    loaded.set(module.name, yield* load(module, entry, loaded, run))
  }
  return loaded
})

/**
 * Every labelled contract of a chain's loaded modules, by label. Two modules exporting one label is a defect naming
 * both.
 *
 * @internal
 */
export const contractsOf = (
  chain: string,
  loaded: ReadonlyMap<string, LoadedModule>
): Effect.Effect<Readonly<Record<string, unknown>>> =>
  Effect.suspend(() => {
    const owners = new Map<string, string>()
    const contracts: Record<string, unknown> = {}
    for (const module of loaded.values()) {
      for (const { contract, ref } of module.contracts) {
        const owner = owners.get(ref.label)
        if (owner !== undefined && owner !== module.name) {
          return Effect.die(
            new Error(
              `devnet: contract label "${ref.label}" on chain "${chain}" is exported by "${owner}" and "${module.name}"`
            )
          )
        }
        owners.set(ref.label, module.name)
        contracts[ref.label] = contract
      }
    }
    return Effect.succeed(contracts)
  })
