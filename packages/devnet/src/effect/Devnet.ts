/**
 * A devnet: several chains, declared once, started together.
 *
 * A declaration names its chains in a record (`{ l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) }`) and
 * the modules it enables. The record form (`Devnet.define`) and the builder (`Devnet.make(id).add(…).enable(…)`)
 * give equal values. Mistakes (a reserved or duplicate name, an undeclared parent, a module on an undeclared
 * chain) are type errors, and the same messages are thrown when a declaration is built dynamically.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { ChainRecord } from "./internal/chainConfig.ts"
import * as Declaration from "./internal/declaration.ts"
import * as Fingerprint from "./internal/fingerprint.ts"
import type { AnyModule } from "./internal/moduleTypes.ts"
import { DeclarationError as DeclarationErrorClass } from "./internal/names.ts"
import { reservedChainNames } from "./internal/reserved.ts"
import type { ChainNames, IdOf } from "./internal/surface.ts"

/**
 * A devnet declaration: its identifier, its chains by name, and its modules. Pure data, and extendable as a class
 * (`class Local extends Devnet.make("local").add({ … }) {}`).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Devnet<Id extends string, Chains extends ChainRecord = {}, Modules extends AnyModule = never> =
  Declaration.Devnet<Id, Chains, Modules>

/**
 * Type-level helpers for `Devnet`.
 *
 * @stability unstable
 * @since 0.0.1
 */
export declare namespace Devnet {
  /**
   * Any devnet declaration.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  export type Any = Declaration.AnyDevnet
  /**
   * The identifier of a declaration.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  export type Identifier<D> = IdOf<D>
  /**
   * The chain names of a declaration.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  export type ChainName<D> = ChainNames<D>
}

/**
 * Which anvil a devnet runs and the dev accounts of its chains.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Options = Declaration.DevnetOptions

/**
 * A declaration that breaks a naming, parent or module rule, thrown when it is built. Its message is the text of
 * the type error the same declaration gets when written statically.
 *
 * @stability unstable
 * @category errors
 * @since 0.0.1
 */
export const DeclarationError = DeclarationErrorClass

/**
 * Starts a declaration with no chains, to build with `.add` and `.enable`.
 *
 * **Example** (A builder declaration)
 *
 * ```ts
 * import { Chain, Devnet } from "devnet/effect"
 *
 * class Local extends Devnet.make("local")
 *   .add({ l1: Chain.ethereum() })
 *   .add({ op: Chain.opStack({ parent: "l1" }) })
 * {}
 * ```
 *
 * @see {@link define} for the record form
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const make = Declaration.make

/**
 * Declares a devnet from a record: `id` (`"devnet"` by default), `chains`, `modules`, `anvil` and `accounts`.
 *
 * **Example** (The record form equals the builder)
 *
 * ```ts import.meta.vitest
 * import { Chain, Devnet } from "devnet/effect"
 *
 * const record = Devnet.define({ id: "local", chains: { l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) } })
 * const builder = Devnet.make("local").add({ l1: Chain.ethereum() }).add({ op: Chain.opStack({ parent: "l1" }) })
 *
 * Devnet.fingerprint(record) === Devnet.fingerprint(builder) // => true
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const define = Declaration.defineDevnet

/**
 * Checks whether a value is a devnet declaration.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isDevnet: (u: unknown) => u is Devnet.Any = Declaration.isDevnet

/**
 * Returns the SHA-256 (hex) of a declaration's canonical form: its chains in order with their resolved chain ids,
 * hardforks, sources and options, and its modules.
 *
 * **Details**
 *
 * Pure and deterministic. Fork URLs, request headers and `Redacted` values never enter it: a fork is identified by
 * its chain id and block. Workers use it to refuse attaching to a devnet started from another declaration.
 *
 * @stability unstable
 * @category utilities
 * @since 0.0.1
 */
export const fingerprint = (self: Devnet.Any): string => Fingerprint.fingerprint(self)

/**
 * The names a chain may not take: they are members of the devnet handle, where chains also appear (`devnet.l1`),
 * or JavaScript hazards such as `then`, which would make the Promise handle awaitable.
 *
 * **Example** (Checking a name)
 *
 * ```ts import.meta.vitest
 * import { Devnet } from "devnet/effect"
 *
 * Devnet.reservedNames.has("then") // => true
 * Devnet.reservedNames.has("l1") // => false
 * ```
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const reservedNames: ReadonlySet<string> = new Set(reservedChainNames)
