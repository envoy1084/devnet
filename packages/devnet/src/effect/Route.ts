/**
 * Routes: how the relayer moves one kind of message from one chain to another.
 *
 * A route watches one event on its source chain, decodes each log into a message, and plans how to deliver it on its
 * destination: a raw transaction (such as an OP Stack `0x7E` deposit), a call signed by the relayer's key, a call
 * from an impersonated address bracketed by storage writes, an anvil admin method, or a sequence of those. The
 * first-party routes (`opDeposits`, `opWithdrawals`, `superchainInterop`, `arbitrumMessaging`) are routes like any
 * other; `route(...)` in `devnet/modules/relayer` makes your own.
 *
 * @stability experimental
 * @since 0.0.1
 */
import type * as Effect from "effect/Effect"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type { AbiEvent, AccessList, Address, Hex, Log, PrivateKeyAccount } from "viem"

import type * as Chain from "./Chain.ts"
import type * as DevnetError from "./DevnetError.ts"
import type * as Relayer from "./Relayer.ts"

const TypeId = "~devnet/effect/Route"

/**
 * A chain a route reads or writes.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Endpoint {
  readonly name: string
  readonly chainId: number
  readonly handle: Chain.Handle
}

/**
 * What a route's functions get: its chains and the relayer's key, which is funded on every destination.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Context {
  readonly source: Endpoint
  readonly destination: Endpoint
  readonly relayer: PrivateKeyAccount
  /** Any chain of the devnet, by name. */
  readonly chain: (name: string) => Endpoint
}

/**
 * A storage write of an `Impersonated` plan.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface StorageWrite {
  readonly address: Address
  readonly slot: Hex
  readonly value: Hex
}

/**
 * A raw signed (or unsigned deposit) transaction, sent as is.
 *
 * @stability experimental
 * @category plans
 * @since 0.0.1
 */
export interface RawTransaction {
  readonly _tag: "RawTransaction"
  readonly serialized: Hex
}

/**
 * A call signed by the relayer's key.
 *
 * @stability experimental
 * @category plans
 * @since 0.0.1
 */
export interface Call {
  readonly _tag: "Call"
  readonly to: Address
  readonly data: Hex
  readonly value?: bigint | undefined
  readonly gas?: bigint | undefined
  readonly accessList?: AccessList | undefined
}

/**
 * A call from an impersonated address (funded for gas), with storage written before it and after it whether it
 * succeeds or not, such as an OP portal's `l2Sender` while it relays a withdrawal.
 *
 * @stability experimental
 * @category plans
 * @since 0.0.1
 */
export interface Impersonated {
  readonly _tag: "Impersonated"
  readonly from: Address
  readonly to: Address
  readonly data: Hex
  readonly value?: bigint | undefined
  readonly gas?: bigint | undefined
  readonly storage?: {
    readonly before: ReadonlyArray<StorageWrite>
    readonly after: ReadonlyArray<StorageWrite>
  } | undefined
}

/**
 * An anvil admin method, without a transaction.
 *
 * @stability experimental
 * @category plans
 * @since 0.0.1
 */
export interface Admin {
  readonly _tag: "Admin"
  readonly method: "anvil_setBalance" | "anvil_addBalance" | "anvil_setStorageAt" | "anvil_setCode"
  readonly params: ReadonlyArray<unknown>
}

/**
 * Several plans, in order; the delivery's receipt is the last transaction's.
 *
 * @stability experimental
 * @category plans
 * @since 0.0.1
 */
export interface Sequence {
  readonly _tag: "Sequence"
  readonly plans: ReadonlyArray<DeliveryPlan>
}

/**
 * How a message is delivered on its destination.
 *
 * @stability experimental
 * @category plans
 * @since 0.0.1
 */
export type DeliveryPlan = RawTransaction | Call | Impersonated | Admin | Sequence

/**
 * Constructors of delivery plans.
 *
 * @stability experimental
 * @category plans
 * @since 0.0.1
 */
export const DeliveryPlan = {
  RawTransaction: (fields: Omit<RawTransaction, "_tag">): RawTransaction => ({ _tag: "RawTransaction", ...fields }),
  Call: (fields: Omit<Call, "_tag">): Call => ({ _tag: "Call", ...fields }),
  Impersonated: (fields: Omit<Impersonated, "_tag">): Impersonated => ({ _tag: "Impersonated", ...fields }),
  Admin: (fields: Omit<Admin, "_tag">): Admin => ({ _tag: "Admin", ...fields }),
  Sequence: (plans: ReadonlyArray<DeliveryPlan>): Sequence => ({ _tag: "Sequence", plans })
}

/**
 * A value, a promise of it, or an effect of it: what a route's functions may return.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export type Result<A> = A | PromiseLike<A> | Effect.Effect<A, unknown>

/**
 * A log a route watches, decoded with its event.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export type WatchedLog = Log<bigint, number, false, AbiEvent, true> & {
  readonly args: Readonly<Record<string, unknown>>
}

/**
 * What `make` takes.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Definition<Id extends string, Message, Chains extends string = string> {
  readonly id: Id
  readonly source: Chains
  readonly destination: Chains
  /** The event to watch, and the addresses emitting it (or a function of the route's chains for them). */
  readonly watch: {
    readonly event: AbiEvent
    readonly address: Address | ReadonlyArray<Address> | ((context: Context) => Address | ReadonlyArray<Address>)
  }
  /** The message a log carries; `undefined` skips the log. */
  readonly decode: (log: WatchedLog, context: Context) => Result<Message | undefined>
  /** The message's id; by default the hash of the route id, the transaction hash and the log index. */
  readonly messageId?: ((message: Message, log: WatchedLog) => Hex) | undefined
  /** Checks a message before it is planned; a failure fails its delivery. */
  readonly validate?: ((message: Message, context: Context) => Effect.Effect<void, DevnetError.DevnetError>) | undefined
  readonly plan: (message: Message, context: Context) => Result<DeliveryPlan>
  /**
   * Prepares the chains once when the relayer starts (before the devnet's baseline), such as installing contracts
   * the route delivers through. Not run in workers that attach to a running devnet.
   */
  readonly setup?: ((context: Context) => Effect.Effect<void, DevnetError.DevnetError>) | undefined
  /** Proposes an L2 output root on the destination, for routes with a proven tier. */
  readonly propose?:
    | ((
      context: Context,
      l2BlockNumber: bigint | undefined
    ) => Effect.Effect<Relayer.Proposal, DevnetError.DevnetError>)
    | undefined
  /**
   * Runs when the relayer starts, in every process (an attached worker too), such as a check added to a chain's
   * transport; the function it returns runs when the relayer stops.
   */
  readonly connect?: ((context: Context) => (() => void) | void) | undefined
  /**
   * Turns a delivery's revert into "wait for this other message" (the message is parked and delivered after the
   * message it names) or "already delivered" (someone relayed it first).
   */
  readonly onRevert?:
    | ((
      revert: { readonly selector: Hex | undefined; readonly data: Hex | undefined },
      message: Message
    ) => { readonly park: Hex } | { readonly delivered: true } | undefined)
    | undefined
}

/**
 * A route, from `make`.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Route<Id extends string = string, Message = unknown, Chains extends string = string>
  extends Pipeable.Pipeable, Definition<Id, Message, Chains>
{
  readonly [TypeId]: typeof TypeId
}

/**
 * Any route.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export type Any = Route<string, any, string>

/**
 * The ids of routes, including routes in nested arrays (`superchainInterop` returns several).
 *
 * @stability experimental
 * @category utility types
 * @since 0.0.1
 */
export type IdsOf<Routes> = Routes extends ReadonlyArray<infer R> ?
  R extends ReadonlyArray<infer N> ? N extends Any ? N["id"] : never
  : R extends Any ? R["id"]
  : never
  : never

/**
 * The chains routes read or write, including routes in nested arrays.
 *
 * @stability experimental
 * @category utility types
 * @since 0.0.1
 */
export type ChainsOf<Routes> = Routes extends ReadonlyArray<infer R>
  ? R extends ReadonlyArray<infer N> ? N extends Route<string, any, infer C> ? C : never
  : R extends Route<string, any, infer C> ? C
  : never
  : never

/**
 * Checks whether a value is a route.
 *
 * @stability experimental
 * @category guards
 * @since 0.0.1
 */
export const isRoute = (u: unknown): u is Any => Predicate.hasProperty(u, TypeId)

const Proto = { ...Pipeable.Prototype, [TypeId]: TypeId }

/**
 * Makes a route.
 *
 * **Example** (A mailbox bridge)
 *
 * ```ts
 * import { parseAbiItem } from "viem"
 * import { Route } from "devnet/effect"
 *
 * declare const mailbox: `0x${string}`
 *
 * const mail = Route.make({
 *   id: "l1->app",
 *   source: "l1",
 *   destination: "app",
 *   watch: { address: mailbox, event: parseAbiItem("event Dispatch(address to, bytes data)") },
 *   decode: (log) => log.args as { readonly to: `0x${string}`; readonly data: `0x${string}` },
 *   plan: (message) => Route.DeliveryPlan.Call({ to: message.to, data: message.data })
 * })
 * ```
 *
 * @stability experimental
 * @category constructors
 * @since 0.0.1
 */
export const make = <const Id extends string, Message, const Chains extends string = string>(
  definition: Definition<Id, Message, Chains>
): Route<Id, Message, Chains> => Object.assign(Object.create(Proto), definition)
