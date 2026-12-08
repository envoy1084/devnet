/**
 * Chain families: what kind of chain anvil emulates.
 *
 * A family decides anvil's network flag (`--network optimism`, `--celo`), the hardfork names a chain may ask for,
 * what devnet features it supports (account abstraction, deposits, Tempo transactions), its defaults (block
 * interval, base fee) and the viem chain template clients are built from. Each family also lists its caveats:
 * where anvil's emulation differs from the real chain. Presets pin a real chain's id and hardfork on top of a
 * family.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type * as Types from "effect/Types"
import type { Chain } from "viem"
import * as chains from "viem/chains"

import type { Network } from "./AnvilOptions.ts"
import type * as Hardfork from "./Hardfork.ts"

const TypeId = "~devnet/effect/Family"
const PresetTypeId = "~devnet/effect/Family/Preset"

/**
 * A devnet feature a family supports: `aa` (account abstraction), `deposit` (OP deposits), `blobs`, `eip7702`,
 * `tempoTransactions` and `feeCurrency` (Celo fee currencies).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Capability = "aa" | "deposit" | "blobs" | "eip7702" | "tempoTransactions" | "feeCurrency"

/**
 * A known difference between anvil's emulation and the real chain.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Caveat {
  readonly id: string
  readonly description: string
}

/**
 * A chain family.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Family<
  out Name extends string = string,
  out Hardforks extends string = string,
  out Aliases extends string = never,
  out Capabilities extends Capability = Capability
> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: {
    readonly _Hardforks: Types.Covariant<Hardforks>
    readonly _Aliases: Types.Covariant<Aliases>
    readonly _Capabilities: Types.Covariant<Capabilities>
  }
  readonly name: Name
  /** What anvil's `--network` (or `--celo`) gets. */
  readonly network: Network
  readonly hardforkNamespace: Hardfork.Namespace
  /** OP Stack chains get L2 client actions, and their parents L1 actions. */
  readonly opFamily: boolean
  readonly capabilities: ReadonlyArray<Capabilities>
  readonly caveats: ReadonlyArray<Caveat>
  readonly defaults: {
    readonly chainId: number
    /** Seconds between block timestamps. */
    readonly blockTimeSeconds: number
    /** The base fee devnet pins, or `undefined` to keep anvil's fee model. */
    readonly baseFee: bigint | undefined
  }
  /** The viem chain clients start from; the devnet sets its id and RPC URLs. */
  readonly viemChain: Chain
}

/**
 * Type-level helpers for `Family`.
 *
 * @stability unstable
 * @since 0.0.1
 */
export declare namespace Family {
  /**
   * Any family.
   *
   * @category utility types
   * @since 0.0.1
   */
  export type Any = Family<string, string, string, Capability>

  /**
   * The hardfork names of a family.
   *
   * @category utility types
   * @since 0.0.1
   */
  export type HardforkOf<F> = F extends Family<string, infer H, string, Capability> ? H : never

  /**
   * The hardfork aliases of a family.
   *
   * @category utility types
   * @since 0.0.1
   */
  export type AliasOf<F> = F extends Family<string, string, infer A, Capability> ? A : never

  /**
   * The capabilities of a family.
   *
   * @category utility types
   * @since 0.0.1
   */
  export type CapabilitiesOf<F> = F extends Family<string, string, string, infer C> ? C : never

  /**
   * What a chain of a family accepts as its hardfork.
   *
   * @category utility types
   * @since 0.0.1
   */
  export type HardforkInput<F> = Hardfork.Input<HardforkOf<F>, AliasOf<F>>
}

/**
 * Checks whether a value is a `Family`.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isFamily = (u: unknown): u is Family.Any => Predicate.hasProperty(u, TypeId)

const variance = { _Hardforks: (_: never) => _, _Aliases: (_: never) => _, _Capabilities: (_: never) => _ }

const Proto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [TypeId]: variance,
  toJSON(this: Family.Any) {
    return { _id: "Family", name: this.name, network: this.network, capabilities: this.capabilities }
  }
}

const makeFamily = <F extends Family.Any>(
  fields: Pick<
    F,
    "name" | "network" | "hardforkNamespace" | "opFamily" | "capabilities" | "caveats" | "defaults" | "viemChain"
  >
): F => Object.assign(Object.create(Proto), fields)

const zero = BigInt(0)

const opNoL1Fee: Caveat = {
  id: "op/no-l1-fee",
  description: "receipts carry no L1 data fee and L1Block/GasPriceOracle have no code, so viem L1-fee actions fail"
}

/**
 * Ethereum: anvil's default network.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const ethereum: Family<"ethereum", Hardfork.Ethereum, Hardfork.EthereumAlias, "aa" | "blobs" | "eip7702"> =
  makeFamily({
    name: "ethereum",
    network: "ethereum",
    hardforkNamespace: "ethereum",
    opFamily: false,
    capabilities: ["aa", "blobs", "eip7702"],
    caveats: [],
    defaults: { chainId: 31337, blockTimeSeconds: 12, baseFee: zero },
    viemChain: chains.mainnet
  })

/**
 * OP Stack chains (`--network optimism`).
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const opStack: Family<"opStack", Hardfork.OpStack, never, "aa" | "deposit" | "eip7702"> = makeFamily({
  name: "opStack",
  network: "optimism",
  hardforkNamespace: "optimism",
  opFamily: true,
  capabilities: ["aa", "deposit", "eip7702"],
  caveats: [opNoL1Fee, { id: "op/no-blobs", description: "blob transactions are rejected" }],
  defaults: { chainId: 31337, blockTimeSeconds: 2, baseFee: zero },
  viemChain: chains.optimism
})

/**
 * Base (`--network base`), available in release builds of anvil only.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const base: Family<"base", Hardfork.Base, never, "aa" | "deposit" | "eip7702"> = makeFamily({
  name: "base",
  network: "base",
  hardforkNamespace: "base",
  opFamily: true,
  capabilities: ["aa", "deposit", "eip7702"],
  caveats: [opNoL1Fee],
  defaults: { chainId: 31337, blockTimeSeconds: 2, baseFee: zero },
  viemChain: chains.base
})

/**
 * Tempo (`--network tempo`), with Tempo transactions. anvil's own fee model is kept.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const tempo: Family<"tempo", Hardfork.Tempo, never, "tempoTransactions" | "eip7702"> = makeFamily({
  name: "tempo",
  network: "tempo",
  hardforkNamespace: "tempo",
  opFamily: false,
  capabilities: ["tempoTransactions", "eip7702"],
  caveats: [{
    id: "tempo/fee-fidelity",
    description: "the dev chain's base fee follows anvil's Tempo rules, which may differ from the live network"
  }],
  defaults: { chainId: 31337, blockTimeSeconds: 1, baseFee: undefined },
  viemChain: chains.tempoLocalnet
})

/**
 * Monad (`--network monad`), available in release builds of anvil only.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const monad: Family<"monad", Hardfork.Monad, never, "aa" | "eip7702"> = makeFamily({
  name: "monad",
  network: "monad",
  hardforkNamespace: "monad",
  opFamily: false,
  capabilities: ["aa", "eip7702"],
  caveats: [{
    id: "monad/full-gas-limit",
    description: "transactions are charged their full gas limit, without refunds"
  }],
  defaults: { chainId: 31337, blockTimeSeconds: 1, baseFee: zero },
  viemChain: chains.monad
})

/**
 * Celo (`--celo`), on Ethereum hardforks.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const celo: Family<
  "celo",
  Hardfork.Ethereum,
  Hardfork.EthereumAlias,
  "aa" | "blobs" | "eip7702" | "feeCurrency"
> = makeFamily({
  name: "celo",
  network: "celo",
  hardforkNamespace: "ethereum",
  opFamily: false,
  capabilities: ["aa", "blobs", "eip7702", "feeCurrency"],
  caveats: [{
    id: "celo/fee-currency",
    description: "fee-currency transactions are accepted but fees are charged in the native currency"
  }],
  defaults: { chainId: 31337, blockTimeSeconds: 1, baseFee: zero },
  viemChain: chains.celo
})

/**
 * A family for another chain: anvil emulates it as `base` (Ethereum by default), and clients use `chain` as their
 * template.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const custom = <F extends Family.Any = typeof ethereum>(options: {
  readonly chain: Chain
  readonly base?: F | undefined
}): Family<"custom", Family.HardforkOf<F>, Family.AliasOf<F>, Family.CapabilitiesOf<F>> => {
  const from = options.base ?? ethereum
  return makeFamily({
    name: "custom",
    network: from.network,
    hardforkNamespace: from.hardforkNamespace,
    opFamily: from.opFamily,
    capabilities: from.capabilities as ReadonlyArray<Family.CapabilitiesOf<F>>,
    caveats: from.caveats,
    defaults: from.defaults,
    viemChain: options.chain
  })
}

/**
 * A real chain on top of a family: its chain id and a pinned hardfork.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Preset<out F extends Family.Any = Family.Any, out ForkOnly extends boolean = boolean>
  extends Pipeable.Pipeable, Inspectable.Inspectable
{
  readonly [PresetTypeId]: typeof PresetTypeId
  readonly name: string
  readonly family: F
  readonly chainId: number
  readonly hardfork: Family.HardforkOf<F>
  readonly viemChain: Chain
  /** The chain can only be forked, not started empty, because anvil cannot emulate it from genesis. */
  readonly forkOnly: ForkOnly
  /** Where the pinned hardfork comes from: the chain's own upgrade record. */
  readonly source: string
  readonly caveats: ReadonlyArray<Caveat>
}

/**
 * Checks whether a value is a `Preset`.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isPreset = (u: unknown): u is Preset => Predicate.hasProperty(u, PresetTypeId)

const PresetProto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [PresetTypeId]: PresetTypeId,
  toJSON(this: Preset) {
    return { _id: "Preset", name: this.name, family: this.family.name, chainId: this.chainId, hardfork: this.hardfork }
  }
}

const evmEquivalent: Caveat = {
  id: "preset/evm-equivalent",
  description: "the chain's own precompiles and system contracts are not emulated"
}

const preset = <F extends Family.Any, const ForkOnly extends boolean = false>(options: {
  readonly name: string
  readonly family: F
  readonly hardfork: Family.HardforkOf<F>
  readonly viemChain: Chain
  readonly source: string
  readonly forkOnly?: ForkOnly | undefined
  readonly caveats?: ReadonlyArray<Caveat> | undefined
}): Preset<F, ForkOnly> =>
  Object.assign(Object.create(PresetProto), {
    name: options.name,
    family: options.family,
    chainId: options.viemChain.id,
    hardfork: options.hardfork,
    viemChain: options.viemChain,
    forkOnly: options.forkOnly ?? false,
    source: options.source,
    caveats: [...options.family.caveats, ...(options.caveats ?? [])]
  })

/**
 * Real chains with a pinned chain id and hardfork: the upgrade active on each chain's mainnet as of December 2026,
 * with its source in `source`.
 *
 * **Details**
 *
 * Superchain members are pinned from their superchain-registry configs. An EVM-equivalent chain is pinned to the
 * Ethereum hardfork whose EVM it matches; its own precompiles and system contracts are not emulated. Mantle runs
 * Osaka's EVM on OP rules up to Jovian, so its pin follows the EVM. Arbitrum can only be forked.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const presets = {
  unichain: preset({
    name: "unichain",
    family: opStack,
    hardfork: "karst",
    viemChain: chains.unichain,
    source:
      "https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/configs/mainnet/unichain.toml"
  }),
  ink: preset({
    name: "ink",
    family: opStack,
    hardfork: "karst",
    viemChain: chains.ink,
    source: "https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/configs/mainnet/ink.toml"
  }),
  worldchain: preset({
    name: "worldchain",
    family: opStack,
    hardfork: "karst",
    viemChain: chains.worldchain,
    source:
      "https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/configs/mainnet/worldchain.toml"
  }),
  mantle: preset({
    name: "mantle",
    family: opStack,
    hardfork: "karst",
    viemChain: chains.mantle,
    source: "https://github.com/mantle-xyz/mantle-v2/releases",
    caveats: [
      { id: "mantle/gas-token", description: "MNT as the gas token is not emulated" },
      {
        id: "mantle/upgrades",
        description:
          "Mantle runs Osaka's EVM on OP rules up to Jovian; the karst pin matches its EVM, not its derivation"
      }
    ]
  }),
  linea: preset({
    name: "linea",
    family: ethereum,
    hardfork: "osaka",
    viemChain: chains.linea,
    source: "https://docs.linea.build/changelog/release-notes",
    caveats: [evmEquivalent]
  }),
  scroll: preset({
    name: "scroll",
    family: ethereum,
    hardfork: "osaka",
    viemChain: chains.scroll,
    source: "https://docs.scroll.io/en/technology/overview/scroll-upgrades/galileo-upgrade",
    caveats: [evmEquivalent]
  }),
  bnb: preset({
    name: "bnb",
    family: ethereum,
    hardfork: "osaka",
    viemChain: chains.bsc,
    source: "https://github.com/bnb-chain/BEPs/blob/master/BEPs/BEP-658.md",
    caveats: [evmEquivalent]
  }),
  polygon: preset({
    name: "polygon",
    family: ethereum,
    hardfork: "osaka",
    viemChain: chains.polygon,
    source: "https://forum.polygon.technology/t/pip-81-lisovo-hardfork/21713",
    caveats: [evmEquivalent]
  }),
  avalanche: preset({
    name: "avalanche",
    family: ethereum,
    hardfork: "cancun",
    viemChain: chains.avalanche,
    source: "https://github.com/ava-labs/avalanchego/releases",
    caveats: [evmEquivalent]
  }),
  arbitrum: preset({
    name: "arbitrum",
    family: ethereum,
    hardfork: "osaka",
    viemChain: chains.arbitrum,
    source: "https://docs.arbitrum.io/run-arbitrum-node/arbos-releases/arbos51",
    forkOnly: true,
    caveats: [{ id: "arbitrum/system-contracts", description: "ArbSys and ArbGasInfo are not emulated" }]
  })
} as const
