const ChainConfigTypeId = "~devnet/effect/Chain/Config"

/** @internal */
export type FamilyName = "ethereum" | "opStack" | "base" | "tempo" | "monad" | "celo" | "custom"

/** @internal */
export type Capability = "aa" | "deposit" | "blobs" | "tempoTransactions"

/** @internal */
export interface CapabilitiesByFamily {
  readonly ethereum: "aa" | "blobs"
  readonly opStack: "aa" | "deposit"
  readonly base: "aa" | "deposit"
  readonly tempo: "tempoTransactions"
  readonly monad: "aa"
  readonly celo: "aa"
  readonly custom: "aa"
}

/** @internal */
export type CapabilitiesOf<F extends FamilyName> = CapabilitiesByFamily[F]

/** @internal */
export type OpFamily = "opStack" | "base"

/** @internal */
export interface ChainConfig<
  F extends FamilyName = FamilyName,
  Id extends number = number,
  Parent extends string | undefined = string | undefined
> {
  readonly [ChainConfigTypeId]: typeof ChainConfigTypeId
  readonly family: F
  readonly chainId: Id | undefined
  readonly parent: Parent
}

/** @internal */
export type ChainRecord = { readonly [name: string]: ChainConfig }

/** @internal */
export interface ChainOptions<Id extends number> {
  readonly chainId?: Id | undefined
}

/** @internal */
export interface ChildChainOptions<Id extends number, Parent extends string | undefined> extends ChainOptions<Id> {
  readonly parent?: Parent | undefined
}

const makeConfig = <F extends FamilyName, Id extends number, Parent extends string | undefined>(
  family: F,
  chainId: Id | undefined,
  parent: Parent
): ChainConfig<F, Id, Parent> => ({ [ChainConfigTypeId]: ChainConfigTypeId, family, chainId, parent })

/** @internal */
export const ethereum = <const Id extends number = number>(options: ChainOptions<Id> = {}) =>
  makeConfig("ethereum", options.chainId, undefined)

/** @internal */
export const opStack = <const Id extends number = number, const Parent extends string | undefined = undefined>(
  options: ChildChainOptions<Id, Parent> = {}
) => makeConfig("opStack", options.chainId, options.parent as Parent)

/** @internal */
export const base = <const Id extends number = number, const Parent extends string | undefined = undefined>(
  options: ChildChainOptions<Id, Parent> = {}
) => makeConfig("base", options.chainId, options.parent as Parent)

/** @internal */
export const tempo = <const Id extends number = number>(options: ChainOptions<Id> = {}) =>
  makeConfig("tempo", options.chainId, undefined)

/** @internal */
export const monad = <const Id extends number = number>(options: ChainOptions<Id> = {}) =>
  makeConfig("monad", options.chainId, undefined)

/** @internal */
export const celo = <const Id extends number = number>(options: ChainOptions<Id> = {}) =>
  makeConfig("celo", options.chainId, undefined)

/** @internal */
export const custom = <const Id extends number = number>(options: ChainOptions<Id> = {}) =>
  makeConfig("custom", options.chainId, undefined)

/** @internal */
export const isChainConfig = (u: unknown): u is ChainConfig =>
  typeof u === "object" && u !== null && ChainConfigTypeId in u
