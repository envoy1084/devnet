import * as Context from "effect/Context"
import * as Pipeable from "effect/Pipeable"

import type { ChainRecord } from "./chainConfig.ts"
import type { AnyModule } from "./moduleTypes.ts"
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

/** @internal */
export type Merge<A, B> = {
  readonly [K in keyof A | keyof B]: K extends keyof B ? B[K] : K extends keyof A ? A[K] : never
}

/**
 * A devnet declaration: pure data, extendable as a class. The record form (`defineDevnet`) and the
 * builder (`make(id).add(...).enable(...)`) produce the same type and an equal value.
 *
 * @internal
 */
export interface Devnet<Id extends string, Chains extends ChainRecord, Modules extends AnyModule>
  extends Pipeable.Pipeable
{
  new(_: never): {}
  readonly [TypeId]: typeof TypeId
  readonly identifier: Id
  readonly chains: Chains
  readonly modules: ReadonlyArray<Modules>
  add<const A extends ChainRecord>(
    chains: A & CheckChains<Merge<Chains, A>, Chains, A>
  ): Devnet<Id, Merge<Chains, A>, Modules>
  enable<const A extends ReadonlyArray<AnyModule>>(
    ...modules: A & CheckModules<Chains, Modules | A[number], A, Modules>
  ): Devnet<Id, Chains, Modules | A[number]>
}

/** @internal */
export type AnyDevnet = Devnet<string, any, any>

const Proto = {
  ...Pipeable.Prototype,
  [TypeId]: TypeId,
  add(this: AnyDevnet, chains: ChainRecord) {
    return makeDevnet(this.identifier, { ...this.chains, ...chains }, this.modules)
  },
  enable(this: AnyDevnet, ...modules: ReadonlyArray<AnyModule>) {
    return makeDevnet(this.identifier, this.chains, [...this.modules, ...modules])
  }
}

const makeDevnet = (identifier: string, chains: ChainRecord, modules: ReadonlyArray<AnyModule>): never => {
  function Devnet() {}
  Object.setPrototypeOf(Devnet, Proto)
  return Object.assign(Devnet, { identifier, chains, modules }) as never
}

/** @internal */
export const make = <const Id extends string>(identifier: Id): Devnet<Id, {}, never> => makeDevnet(identifier, {}, [])

/** @internal */
export const defineDevnet = <
  const Chains extends ChainRecord,
  const Id extends string = "devnet",
  const Ms extends ReadonlyArray<AnyModule> = readonly []
>(config: {
  readonly id?: Id | undefined
  readonly chains: Chains & CheckChains<Chains, {}, Chains>
  readonly modules?: (Ms & CheckModules<Chains, Ms[number], Ms>) | undefined
  readonly accounts?: { readonly count?: number | undefined; readonly mnemonic?: string | undefined } | undefined
}): Devnet<Id, Chains, Ms[number]> => makeDevnet(config.id ?? "devnet", config.chains, config.modules ?? [])

/** @internal */
export const isDevnet = (u: unknown): u is AnyDevnet => typeof u === "function" && TypeId in u

const keys = new Map<string, Context.Service<unknown, unknown>>()

const keyFor = (key: string) => {
  const existing = keys.get(key)
  if (existing !== undefined) return existing
  const created = Context.Service<unknown, unknown>(key)
  keys.set(key, created)
  return created
}

/** @internal */
export const chainKey = (devnet: string, chain: string) => `devnet/Chain/${devnet}/${chain}`

/** @internal */
export const moduleKey = (devnet: string, chain: string, module: string) => `devnet/Module/${devnet}/${chain}/${module}`

/**
 * The keyed Effect service of one chain of a declaration.
 *
 * @internal
 */
export const chain = <D extends AnyDevnet, const K extends ChainNames<D>>(
  devnet: D,
  name: K
): Context.Service<ChainServiceId<IdOf<D>, K>, EffectChain<D, K>> => keyFor(chainKey(devnet.identifier, name)) as never

/**
 * The keyed Effect service of one module's outputs on one chain.
 *
 * @internal
 */
export const module = <D extends AnyDevnet, const K extends ChainNames<D>, const M extends ModuleNamesOn<D, K>>(
  devnet: D,
  chainName: K,
  name: M
): Context.Service<ModuleServiceId<IdOf<D>, K, M>, EffectModuleOutput<D, K, M>> =>
  keyFor(moduleKey(devnet.identifier, chainName, name)) as never
