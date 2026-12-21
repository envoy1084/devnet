import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Effectable from "effect/Effectable"
import * as Inspectable from "effect/Inspectable"
import * as Option from "effect/Option"
import * as Pipeable from "effect/Pipeable"

import type { AccountsOptions } from "../AnvilOptions.ts"
import * as DevnetError from "../DevnetError.ts"

import type { ChainRecord } from "./chainConfig.ts"
import type { AnyModule } from "./moduleTypes.ts"
import { DeclarationError, resolveChainIds, validateChains, validateModules } from "./names.ts"
import type {
  ChainNames,
  ChainServiceIds,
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
  /**
   * What the setup module cache keeps of each layer: `"accounts"` (the default) the accounts and the head, `"full"`
   * every block, transaction and receipt too, so logs and block history survive a cached start. Isolated copies
   * start from a baseline of the same kind.
   */
  readonly cache?: { readonly kind?: "accounts" | "full" | undefined } | undefined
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
  readonly cache?: DevnetOptions["cache"]
}): Devnet<Id, Chains, Ms[number]> => {
  const declared = (make(config.id ?? "devnet", {
    anvil: config.anvil,
    accounts: config.accounts,
    genesisTimestamp: config.genesisTimestamp,
    cache: config.cache
  }) as AnyDevnet)
    .add(config.chains as never)
  const modules = (config.modules ?? []) as ReadonlyArray<AnyModule>
  return (modules.length === 0 ? declared : declared.enable(...(modules as never))) as never
}

/**
 * The declaration with the named chains on other chain ids, under `identifier` and with `options`: the same chains
 * (the others on the ids they resolved to) and modules, checked again as a new declaration.
 *
 * @since 0.0.1
 */
export const withChainIds = (
  self: AnyDevnet,
  chainIds: Readonly<Record<string, number>>,
  identifier: string,
  options: DevnetOptions
): AnyDevnet => {
  for (const name of Object.keys(chainIds)) {
    if (!Object.hasOwn(self.chains, name)) {
      throw new DeclarationError(`devnet: withChainIds names chain "${name}", which is not declared`)
    }
  }
  // Every other chain keeps the id it resolved to: a fresh chain's default id would otherwise move to one freed here.
  const resolved = resolveChainIds(self.chains)
  const chains: ChainRecord = Object.fromEntries(
    Object.entries(self.chains as ChainRecord).map(([name, chain]) => [
      name,
      { ...chain, chainId: Object.hasOwn(chainIds, name) ? chainIds[name] : resolved[name] }
    ])
  )
  const checked = validateChains({}, chains)
  return makeDevnet(identifier, checked, validateModules(checked, [], self.modules), options)
}

/** @since 0.0.1 */
export const isDevnet = (u: unknown): u is AnyDevnet => typeof u === "function" && TypeId in u

const keys = new Map<string, Context.Service<unknown, unknown>>()

/**
 * Makes yielding `service` without a provider die with `missing()` instead of Effect's bare "Service not found".
 * Only the key's own evaluation changes: lookups, layers and `Context` maps still go by the key string.
 */
const dieWhenMissing = (service: Context.Service<unknown, unknown>, missing: () => DevnetError.DevnetError) => {
  const evaluate = function(this: Effect.Effect<unknown>) {
    return Effect.flatMap(
      Effect.serviceOption(this as unknown as Context.Service<unknown, unknown>),
      Option.match({ onNone: () => Effect.die(missing()), onSome: Effect.succeed })
    )
  }
  // `Effectable.Prototype` stores `evaluate` under Effect's own key; reuse that key, whatever it is.
  const primitive = Effectable.Prototype<Effect.Effect<unknown>>({ label: "Service", evaluate }) as object
  const slot = Reflect.ownKeys(primitive).find((key) => Reflect.get(primitive, key) === evaluate)
  if (slot === undefined) return
  Object.setPrototypeOf(service, Object.create(Object.getPrototypeOf(service), { [slot]: { value: evaluate } }))
}

/**
 * The one `Context.Service` for a key string, so keys built in separate calls share a slot. With `missing`, yielding
 * it without a provider dies with that error.
 *
 * @since 0.0.1
 */
export const keyFor = (key: string, missing?: () => DevnetError.DevnetError) => {
  const existing = keys.get(key)
  if (existing !== undefined) return existing
  const created = Context.Service<unknown, unknown>(key)
  if (missing !== undefined) dieWhenMissing(created, missing)
  keys.set(key, created)
  return created
}

/**
 * The error of a devnet service yielded without the layer that provides it, naming the call, the declaration and the
 * layer.
 *
 * @since 0.0.1
 */
export const notProvided = (devnet: AnyDevnet, method: string, service: (declaration: string) => string) => () => {
  const declaration = devnet.name !== "" && devnet.name !== "Devnet"
    ? devnet.name
    : `Devnet.make(${JSON.stringify(devnet.identifier)})`
  return new DevnetError.DevnetError({
    module: "Devnet",
    method,
    reason: new DevnetError.NotProvided({ service: service(declaration), devnet: devnet.identifier, declaration })
  })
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
): Context.Service<ChainServiceIds<IdOf<D>, K>, EffectChain<D, K>> =>
  keyFor(
    chainKey(devnet.identifier, name),
    notProvided(devnet, "chain", (declaration) => `Devnet.chain(${declaration}, ${JSON.stringify(name)})`)
  ) as never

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
  keyFor(
    moduleKey(devnet.identifier, chainName, name),
    notProvided(
      devnet,
      "module",
      (declaration) => `Devnet.module(${declaration}, ${JSON.stringify(chainName)}, ${JSON.stringify(name)})`
    )
  ) as never
