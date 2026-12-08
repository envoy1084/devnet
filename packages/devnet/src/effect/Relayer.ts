/**
 * The relayer of a devnet: the messages its routes observed, their deliveries, and how and when it relays.
 *
 * The `relayer` module (`devnet/modules/relayer`) adds it to the devnet handle as `devnet.relayer`. In `manual` mode
 * (the default) nothing moves until `flush`, which scans every route, delivers what is ready, and repeats until a round
 * observes nothing new, so a deposit whose L2 call starts a withdrawal is relayed in one call. `auto` relays on each
 * new source block; `delayed` holds messages until enough blocks or chain time have passed. The relayer takes part in
 * the devnet's snapshots: a revert restores its messages and cursors with the chains.
 *
 * @stability experimental
 * @since 0.0.1
 */
import type * as Duration from "effect/Duration"
import type * as Effect from "effect/Effect"
import type * as Stream from "effect/Stream"
import type { Address, Hex, TransactionReceipt } from "viem"

import type * as DevnetError from "./DevnetError.ts"

/**
 * When the relayer relays: on `flush` only, on every new source block, or after a delay counted in source blocks or
 * chain seconds (`devnet.clock.advance` moves it).
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export type Mode =
  | "manual"
  | "auto"
  | {
    readonly delayed: {
      readonly blocks?: number | undefined
      readonly seconds?: number | undefined
      /** Relay on new blocks (`true`) or only on `flush` (`false`, the default). */
      readonly auto?: boolean | undefined
    }
  }

/**
 * Where a message was emitted.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Origin {
  readonly chain: string
  readonly blockNumber: bigint
  readonly blockHash: Hex
  readonly transactionHash: Hex
  readonly logIndex: number
  readonly timestamp: bigint
}

/**
 * A message a route observed.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Message<RouteId extends string = string> {
  /** Route-defined: the L2 transaction hash of a deposit, the withdrawal hash, the interop message hash. */
  readonly id: Hex
  readonly route: RouteId
  readonly source: Origin
  readonly payload: unknown
  readonly status: "pending" | "parked" | "delivered" | "failed" | "dropped"
  /** In delayed mode, when it may be delivered. */
  readonly readyAt?: { readonly block?: bigint | undefined; readonly time?: bigint | undefined } | undefined
  /** The message a parked message waits for. */
  readonly dependency?: Hex | undefined
}

/**
 * A delivered message.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Delivery<RouteId extends string = string> {
  readonly message: Message<RouteId>
  readonly destination: string
  /** The last transaction of the delivery; none for an admin-only plan. */
  readonly destinationTransactionHash: Hex | undefined
  readonly receipt: TransactionReceipt | undefined
}

/**
 * Something that happened to a message.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export type Event<RouteId extends string = string> =
  | { readonly _tag: "MessageObserved"; readonly message: Message<RouteId> }
  | { readonly _tag: "MessageParked"; readonly message: Message<RouteId>; readonly dependency: Hex }
  | { readonly _tag: "MessageDelivered"; readonly delivery: Delivery<RouteId> }
  | { readonly _tag: "MessageFailed"; readonly message: Message<RouteId>; readonly error: DevnetError.DevnetError }
  | { readonly _tag: "MessageDropped"; readonly message: Message<RouteId>; readonly reason: string | undefined }

/**
 * Selects messages: by route, status or id.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface MessageFilter<RouteId extends string = string> {
  readonly route?: RouteId | ReadonlyArray<RouteId> | undefined
  readonly status?: Message["status"] | ReadonlyArray<Message["status"]> | undefined
  readonly id?: Hex | undefined
}

/**
 * A devnet proposal of an L2 output root, for the proven withdrawal tier.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Proposal {
  readonly gameIndex: bigint
  readonly game: Address
  readonly rootClaim: Hex
  readonly l2BlockNumber: bigint
}

/**
 * The relayer, on `devnet.relayer`.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Service<RouteId extends string = string> {
  readonly routes: ReadonlyArray<RouteId>
  /** Scans and delivers until nothing new appears; every delivery made, in order. */
  readonly flush: (
    options?: { readonly route?: RouteId | ReadonlyArray<RouteId> | undefined }
  ) => Effect.Effect<ReadonlyArray<Delivery<RouteId>>, DevnetError.DevnetError>
  /** Scans the routes without delivering; the messages it observed. */
  readonly scan: (
    options?: { readonly route?: RouteId | ReadonlyArray<RouteId> | undefined }
  ) => Effect.Effect<ReadonlyArray<Message<RouteId>>, DevnetError.DevnetError>
  readonly pending: (filter?: MessageFilter<RouteId>) => Effect.Effect<ReadonlyArray<Message<RouteId>>>
  readonly messages: (filter?: MessageFilter<RouteId>) => Effect.Effect<ReadonlyArray<Message<RouteId>>>
  /** Delivers one message now, whatever the mode and its delay. */
  readonly deliver: (message: Message<RouteId> | Hex) => Effect.Effect<Delivery<RouteId>, DevnetError.DevnetError>
  /** Never delivers a message. */
  readonly drop: (
    message: Message<RouteId> | Hex,
    options?: { readonly reason?: string | undefined }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  /** Waits for a message matching the filter, from the event stream; fails with `RelayFailed` at the timeout. */
  readonly waitFor: (
    filter: MessageFilter<RouteId>,
    options: { readonly timeout: Duration.Input }
  ) => Effect.Effect<Message<RouteId>, DevnetError.DevnetError>
  readonly mode: Effect.Effect<Mode>
  readonly setMode: (mode: Mode) => Effect.Effect<void>
  readonly events: Stream.Stream<Event<RouteId>>
  /** Proposes an L2 output root on the L1 of a proven-tier withdrawal route. */
  readonly propose: (
    options: { readonly route: RouteId; readonly l2BlockNumber?: bigint | undefined }
  ) => Effect.Effect<Proposal, DevnetError.DevnetError>
}
