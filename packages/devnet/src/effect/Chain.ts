/**
 * The chains of a devnet: how to declare one, and the handle of one that runs.
 *
 * A declaration is pure data (`Chain.ethereum({ … })`, `Chain.opStack({ parent: "l1" })`): its family, chain id,
 * hardfork, where its state comes from and anvil's options. `Devnet.layer` starts it, and `Devnet.chain(D, name)`
 * gives its running handle.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as ChainConfig from "./internal/chainConfig.ts"
import { reservedModuleNames } from "./internal/reserved.ts"

/**
 * A chain declaration: its family, chain id, parent, hardfork, source and anvil's options.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Declaration<
  F extends ChainConfig.FamilyName = ChainConfig.FamilyName,
  Id extends number = number,
  Parent extends string | undefined = string | undefined
> = ChainConfig.ChainConfig<F, Id, Parent>

/**
 * The options every chain declaration takes.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Options<Id extends number = number> = ChainConfig.ChainOptions<Id>

/**
 * The options of a chain that settles on a parent (OP Stack, Base).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ChildOptions<Id extends number = number, Parent extends string | undefined = string | undefined> =
  ChainConfig.ChildChainOptions<Id, Parent>

/**
 * Declares an Ethereum chain.
 *
 * **Details**
 *
 * Without a `chainId`, the chain gets the family's default (31337), or the next free id when another chain of the
 * devnet already uses it. The hardfork defaults to `"mainnet"`, the source to an empty genesis at a pinned time.
 *
 * **Example** (A fresh chain and a pinned one)
 *
 * ```ts
 * import { Chain } from "devnet/effect"
 *
 * Chain.ethereum()
 * Chain.ethereum({ chainId: 1337, hardfork: "prague" })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const ethereum = ChainConfig.ethereum

/**
 * Declares an OP Stack chain, settling on `parent`, an Ethereum chain of the same devnet.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const opStack = ChainConfig.opStack

/**
 * Declares a Base chain, settling on `parent`, an Ethereum chain of the same devnet.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const base = ChainConfig.base

/**
 * Declares a Tempo chain, run by `anvil --network tempo`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const tempo = ChainConfig.tempo

/**
 * Declares a Monad chain.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const monad = ChainConfig.monad

/**
 * Declares a Celo chain.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const celo = ChainConfig.celo

/**
 * Declares a chain of a custom family (`Family.custom`), or of Ethereum's rules with another viem chain.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const custom = ChainConfig.custom

/**
 * Declares a real chain from a preset (`Family.presets`): its chain id, pinned hardfork and viem chain. Fork-only
 * presets need a `Source.fork` source.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const preset = ChainConfig.preset

/**
 * Checks whether a value is a chain declaration.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isDeclaration: (u: unknown) => u is Declaration = ChainConfig.isChainConfig

/**
 * The names a module may not take: they are members of the chain handle, where modules put their fields.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const reservedNames: ReadonlySet<string> = new Set(reservedModuleNames)
