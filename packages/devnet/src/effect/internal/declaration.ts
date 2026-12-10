import * as Context from "effect/Context"
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"

import type { AccountsOptions } from "../AnvilOptions.ts"

import type { ChainRecord } from "./chainConfig.ts"
import type { AnyModule } from "./moduleTypes.ts"
import { validateChains, validateModules } from "./names.ts"
import type {
  ChainNames,
  ChainServiceId,
  EffectChain,
  EffectModuleOutput,
  IdOf,
  ModuleNamesOn,
  ModuleServiceId
} from "./surface.ts"
import type { CheckChains, CheckModules } from "./validation.ts"

const TypeId = "~devnet/effect/Devnet"

/**
 * Which anvil a devnet runs and what every chain's dev accounts are.
 *
 * @since 0.0.1
 */
export interface DevnetOptions {
  /** An anvil binary to use instead of the one devnet resolves. */
  readonly anvil?: { readonly binary?: string | undefined } | undefined
  /** Dev accounts for every chain that does not set its own `anvil.accounts`. */
  readonly accounts?: Pick<AccountsOptions, "count" | "mnemonic" | "balance"> | undefined
  /**
   * The genesis time, in seconds, of every chain with an `empty` source and no `timestamp` of its own, or `"now"` for
   * the wall clock when the devnet starts. `Anvil.defaults.genesisTimestamp` (2026-01-01T00:00:00Z) by default.
   */
  readonly genesisTimestamp?: bigint | "now" | undefined
}

/** @since 0.0.1 */
export type Merge<A, B> = {
  readonly [K in keyof A | keyof B]: K extends keyof B ? B[K] : K extends keyof A ? A[K] : never
}

/**
 * A devnet declaration: pure data, extendable as a class. The record form (`defineDevnet`) and the
 * builder (`make(id).add(...).enable(...)`) produce the same type and an equal value.
 *
 * @since 0.0.1
 */
export interface Devnet<Id extends string, Chains extends ChainRecord, Modules extends AnyModule>
  extends Pipeable.Pipeable, Inspectable.Inspectable
{
  new(_: never): {}
  readonly [TypeId]: typeof TypeId
  readonly identifier: Id
  readonly chains: Chains
  readonly modules: ReadonlyArray<Modules>
  readonly options: DevnetOptions
  add<const A extends ChainRecord>(
    chains: A & CheckChains<Merge<Chains, A>, Chains, A>
  ): Devnet<Id, Merge<Chains, A>, Modules>
  enable<const A extends ReadonlyArray<AnyModule>>(
    ...modules: A & CheckModules<Chains, Modules | A[number], A, Modules>
  ): Devnet<Id, Chains, Modules | A[number]>
}

/** @since 0.0.1 */
export type AnyDevnet = Devnet<string, any, any>

const Proto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  add(this: AnyDevnet, chains: ChainRecord) {
    return makeDevnet(this.identifier, validateChains(this.chains, chains), this.modules, this.options)
  },
  enable(this: AnyDevnet, ...modules: ReadonlyArray<AnyModule>) {
    return makeDevnet(this.identifier, this.chains, validateModules(this.chains, this.modules, modules), this.options)
  },
  toJSON(this: AnyDevnet) {
    return {
      _id: "Devnet",
      identifier: this.identifier,
      chains: Object.keys(this.chains),
      modules: this.modules.map((module: AnyModule) => module.name)
    }
  }
}

const makeDevnet = (
  identifier: string,
  chains: ChainRecord,
  modules: ReadonlyArray<AnyModule>,
  options: DevnetOptions
): never => {
  // A function, so that `class Local extends Devnet.make("local").add(…) {}` works.
  function Devnet() {}
  Object.setPrototypeOf(Devnet, Proto)
  return Object.assign(Devnet, { identifier, chains, modules, options }) as never
}

/** @since 0.0.1 */
export const make = <const Id extends string>(identifier: Id, options: DevnetOptions = {}): Devnet<Id, {}, never> =>
  makeDevnet(identifier, {}, [], options)

/**
 * The record form. It is the builder underneath (`make(id, options).add(chains).enable(...modules)`), so both
 * forms give equal values.
 *
 * @since 0.0.1
 */
export const defineDevnet = <
  const Chains extends ChainRecord,
  const Id extends string = "devnet",
  const Ms extends ReadonlyArray<AnyModule> = readonly []
>(config: {
  readonly id?: Id | undefined
  readonly chains: Chains & CheckChains<Chains, {}, Chains>
  readonly modules?: (Ms & CheckModules<Chains, Ms[number], Ms>) | undefined
  readonly anvil?: DevnetOptions["anvil"]
  readonly accounts?: DevnetOptions["accounts"]
  readonly genesisTimestamp?: DevnetOptions["genesisTimestamp"]
}): Devnet<Id, Chains, Ms[number]> => {
  const declared = (make(config.id ?? "devnet", {
    anvil: config.anvil,
    accounts: config.accounts,
    genesisTimestamp: config.genesisTimestamp
  }) as AnyDevnet)
    .add(config.chains as never)
  const modules = (config.modules ?? []) as ReadonlyArray<AnyModule>
  return (modules.length === 0 ? declared : declared.enable(...(modules as never))) as never
}

/** @since 0.0.1 */
export const isDevnet = (u: unknown): u is AnyDevnet => typeof u === "function" && TypeId in u

const keys = new Map<string, Context.Service<unknown, unknown>>()

/**
 * The one `Context.Service` for a key string, so keys built in separate calls share a slot.
 *
 * @since 0.0.1
 */
export const keyFor = (key: string) => {
  const existing = keys.get(key)
  if (existing !== undefined) return existing
  const created = Context.Service<unknown, unknown>(key)
  keys.set(key, created)
  return created
}

/** @since 0.0.1 */
export const devnetKey = (devnet: string) => `devnet/Devnet/${devnet}`

/** @since 0.0.1 */
export const isolationKey = (devnet: string) => `devnet/Isolation/${devnet}`

/** @since 0.0.1 */
export const chainKey = (devnet: string, chain: string) => `devnet/Chain/${devnet}/${chain}`

/** @since 0.0.1 */
export const moduleKey = (devnet: string, chain: string, module: string) => `devnet/Module/${devnet}/${chain}/${module}`

/**
 * The keyed Effect service of one chain of a declaration. A union of names requires each named chain's service, so
 * `Devnet.layer` provides it; the mapped form keeps a generic `K` as `ChainServiceId<Id, K>`.
 *
 * @since 0.0.1
 */
export const chain = <D extends AnyDevnet, const K extends ChainNames<D>>(
  devnet: D,
  name: K
): Context.Service<{ readonly [N in K]: ChainServiceId<IdOf<D>, N> }[K], EffectChain<D, K>> =>
  keyFor(chainKey(devnet.identifier, name)) as never

/**
 * The keyed Effect service of one module's outputs on one chain.
 *
 * @since 0.0.1
 */
export const module = <D extends AnyDevnet, const K extends ChainNames<D>, const M extends ModuleNamesOn<D, K>>(
  devnet: D,
  chainName: K,
  name: M
): Context.Service<ModuleServiceId<IdOf<D>, K, M>, EffectModuleOutput<D, K, M>> =>
  keyFor(moduleKey(devnet.identifier, chainName, name)) as never
