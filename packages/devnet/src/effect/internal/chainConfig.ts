/**
 * @since 0.0.1
 */
import type { Address, Chain } from "viem"

import type { AnvilOptions } from "../AnvilOptions.ts"
import type * as Backend from "../Backend.ts"
import type { Declaration as ChainConfig, OpL1Contracts } from "../Chain.ts"
import * as Family from "../Family.ts"
import * as Source from "../Source.ts"

// The public interfaces, under the names the internal modules use; an alias here would leak into the declarations
// consumers emit.
export type { ChainConfig, OpL1Contracts }

/** @since 0.0.1 */
export const TypeId = "~devnet/effect/Chain/Config"

/** @since 0.0.1 */
export type FamilyName = "ethereum" | "opStack" | "base" | "tempo" | "monad" | "celo" | "custom"

/** @since 0.0.1 */
export type Capability = "aa" | "deposit" | "blobs" | "tempoTransactions"

/** @since 0.0.1 */
export interface CapabilitiesByFamily {
  readonly ethereum: "aa" | "blobs"
  readonly opStack: "aa" | "deposit"
  readonly base: "aa" | "deposit"
  readonly tempo: "tempoTransactions"
  readonly monad: "aa"
  readonly celo: "aa"
  readonly custom: "aa"
}

/** @since 0.0.1 */
export type CapabilitiesOf<F extends FamilyName> = CapabilitiesByFamily[F]

/** @since 0.0.1 */
export type OpFamily = "opStack" | "base"

/** @since 0.0.1 */
export type ChainRecord = { readonly [name: string]: ChainConfig }

/** @since 0.0.1 */
export interface ChainOptions<Id extends number> {
  /** The chain id; by default the family's, or the next free one when another chain already uses it. */
  readonly chainId?: Id | undefined
  /** A hardfork of the family, an alias, or `"mainnet"` (the default). */
  readonly hardfork?: string | undefined
  /** Where the chain's state comes from: an empty genesis by default. */
  readonly source?: Source.Source | undefined
  /** anvil's options, grouped. */
  readonly anvil?: AnvilOptions | undefined
  /** Seconds between block timestamps (the family's block time by default), or `"wall-clock"`. */
  readonly timestampInterval?: number | "wall-clock" | undefined
  /** Where the chain runs, such as `Container.anvil()`; a local anvil process by default. */
  readonly backend?: Backend.Ref | undefined
  /** Contracts the chain's genesis already holds, added to its viem chain, such as `{ multicall3: { address } }`. */
  readonly viemContracts?: Readonly<Record<string, { readonly address: Address }>> | undefined
}

/** @since 0.0.1 */
export interface ChildChainOptions<Id extends number, Parent extends string | undefined> extends ChainOptions<Id> {
  /** The chain this one settles on, which must be an ethereum-family chain of the same devnet. */
  readonly parent?: Parent | undefined
  /** Its contracts on the parent (portal, bridges, dispute game factory), such as `superchain()`'s. */
  readonly l1Contracts?: OpL1Contracts | undefined
}

const makeConfig = <F extends FamilyName, Id extends number, Parent extends string | undefined>(
  definition: Family.Family.Any,
  options: ChainOptions<Id>,
  parent: Parent,
  defaults: {
    readonly hardfork?: string | undefined
    readonly viemChain?: Chain | undefined
    readonly caveats?: ReadonlyArray<Family.Caveat> | undefined
    readonly forkOnly?: boolean | undefined
  } = {}
): ChainConfig<F, Id, Parent> => ({
  [TypeId]: TypeId,
  family: definition.name as F,
  // An engine that always runs one chain id (the real Tempo node, Nitro) gives it to the chain.
  chainId: options.chainId ?? (options.backend?.chainId as Id | undefined),
  parent,
  definition,
  hardfork: options.hardfork ?? defaults.hardfork ?? "mainnet",
  source: options.source ?? Source.empty(),
  anvil: options.anvil ?? {},
  timestampInterval: options.timestampInterval ?? definition.defaults.blockTimeSeconds,
  viemChain: defaults.viemChain ?? definition.viemChain,
  caveats: defaults.caveats ?? definition.caveats,
  forkOnly: defaults.forkOnly ?? false,
  backend: options.backend,
  l1Contracts: (options as { readonly l1Contracts?: OpL1Contracts | undefined }).l1Contracts,
  viemContracts: options.viemContracts
})

/** @since 0.0.1 */
export const ethereum = <const Id extends number = number>(options: ChainOptions<Id> = {}) =>
  makeConfig<"ethereum", Id, undefined>(Family.ethereum, options, undefined)

/** @since 0.0.1 */
export const opStack = <const Id extends number = number, const Parent extends string | undefined = undefined>(
  options: ChildChainOptions<Id, Parent> = {}
) => makeConfig<"opStack", Id, Parent>(Family.opStack, options, options.parent as Parent)

/** @since 0.0.1 */
export const base = <const Id extends number = number, const Parent extends string | undefined = undefined>(
  options: ChildChainOptions<Id, Parent> = {}
) => makeConfig<"base", Id, Parent>(Family.base, options, options.parent as Parent)

/** @since 0.0.1 */
export const pathUsd: Address = "0x20c0000000000000000000000000000000000000"

/** @since 0.0.1 */
export const tempo = <const Id extends number = number>(
  options: ChainOptions<Id> & {
    /** The fee token clients pay with by default (viem's `chain.feeToken`); PathUSD by default. */
    readonly feeToken?: Address | undefined
  } = {}
) =>
  makeConfig<"tempo", Id, undefined>(Family.tempo, options, undefined, {
    viemChain: { ...Family.tempo.viemChain, feeToken: options.feeToken ?? pathUsd } as Chain
  })

/** @since 0.0.1 */
export const monad = <const Id extends number = number>(options: ChainOptions<Id> = {}) =>
  makeConfig<"monad", Id, undefined>(Family.monad, options, undefined)

/** @since 0.0.1 */
export const celo = <const Id extends number = number>(options: ChainOptions<Id> = {}) =>
  makeConfig<"celo", Id, undefined>(Family.celo, options, undefined)

/** @since 0.0.1 */
export const custom = <const Id extends number = number>(
  options: ChainOptions<Id> & { readonly family?: Family.Family.Any | undefined } = {}
) =>
  makeConfig<"custom", Id, undefined>(
    options.family ?? Family.custom({ chain: Family.ethereum.viemChain }),
    options,
    undefined
  )

type PresetFamilyName<P extends Family.Preset> = P["family"]["name"] & FamilyName

/**
 * The options of `preset`: a hardfork of the preset's family instead of its pin, and, for a preset anvil can only
 * fork, a fork source.
 *
 * @since 0.0.1
 */
export type PresetOptions<P extends Family.Preset, Parent extends string | undefined> =
  & Omit<ChildChainOptions<number, Parent>, "chainId" | "hardfork">
  & { readonly hardfork?: Family.Family.HardforkOf<P["family"]> | "mainnet" | undefined }
  & (P["forkOnly"] extends true ? { readonly source: Source.Fork } : unknown)

/** @since 0.0.1 */
export const preset: {
  <const P extends Family.Preset<Family.Family.Any, true>, const Parent extends string | undefined = undefined>(
    preset: P,
    options: PresetOptions<P, Parent>
  ): ChainConfig<PresetFamilyName<P>, P["chainId"], Parent>
  <const P extends Family.Preset<Family.Family.Any, false>, const Parent extends string | undefined = undefined>(
    preset: P,
    options?: PresetOptions<P, Parent>
  ): ChainConfig<PresetFamilyName<P>, P["chainId"], Parent>
} = (preset: Family.Preset, options: PresetOptions<Family.Preset, string | undefined> = {}) =>
  makeConfig(preset.family, { ...options, chainId: preset.chainId }, options.parent, {
    hardfork: preset.hardfork,
    viemChain: preset.viemChain,
    caveats: preset.caveats,
    forkOnly: preset.forkOnly
  }) as never

/** @since 0.0.1 */
export const isChainConfig = (u: unknown): u is ChainConfig => typeof u === "object" && u !== null && TypeId in u
