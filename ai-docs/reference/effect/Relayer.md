# devnet/effect/Relayer

The relayer of a devnet: the messages its routes observed, their deliveries, and how and when it relays.

The `relayer` module (`devnet/modules/relayer`) adds it to the devnet handle as `devnet.relayer`. In `manual` mode
(the default) nothing moves until `flush`, which scans every route, delivers what is ready, and repeats until a round
observes nothing new, so a deposit whose L2 call starts a withdrawal is relayed in one call. `auto` relays on each
new source block; `delayed` holds messages until enough blocks or chain time have passed. The relayer takes part in
the devnet's snapshots: a revert restores its messages and cursors with the chains.

```ts
import { … } from "devnet/effect/Relayer"
```

Since 0.0.1. Stability: experimental.

[API reference](../README.md) · [Guides](../../README.md) · [Models](#models)

## Models

### Delivery

Since 0.0.1. Stability: experimental.

A delivered message.

```ts
interface Delivery<RouteId extends string = string> {
  readonly message: Message<RouteId>
  readonly destination: string
  readonly destinationTransactionHash: Hex | undefined
  readonly receipt: TransactionReceipt | undefined
}
```

**Members**

- `destinationTransactionHash`: The last transaction of the delivery; none for an admin-only plan.

### Event

Since 0.0.1. Stability: experimental.

Something that happened to a message.

```ts
type Event<RouteId extends string = string> =
  | { readonly _tag: "MessageObserved"; readonly message: Message<RouteId> }
  | { readonly _tag: "MessageParked"; readonly message: Message<RouteId>; readonly dependency: Hex }
  | { readonly _tag: "MessageDelivered"; readonly delivery: Delivery<RouteId> }
  | { readonly _tag: "MessageFailed"; readonly message: Message<RouteId>; readonly error: DevnetError.DevnetError }
  | { readonly _tag: "MessageDropped"; readonly message: Message<RouteId>; readonly reason: string | undefined }
```

### Message

Since 0.0.1. Stability: experimental.

A message a route observed.

```ts
interface Message<RouteId extends string = string> {
  readonly id: Hex
  readonly route: RouteId
  readonly source: Origin
  readonly payload: unknown
  readonly status: "pending" | "parked" | "delivered" | "failed" | "dropped"
  readonly readyAt?: { readonly block?: bigint | undefined; readonly time?: bigint | undefined } | undefined
  readonly dependency?: Hex | undefined
}
```

**Members**

- `id`: Route-defined: the L2 transaction hash of a deposit, the withdrawal hash, the interop message hash.
- `readyAt`: In delayed mode, when it may be delivered.
- `dependency`: The message a parked message waits for.

### MessageFilter

Since 0.0.1. Stability: experimental.

Selects messages: by route, status or id.

```ts
interface MessageFilter<RouteId extends string = string> {
  readonly route?: RouteId | ReadonlyArray<RouteId> | undefined
  readonly status?: Message["status"] | ReadonlyArray<Message["status"]> | undefined
  readonly id?: Hex | undefined
}
```

### Mode

Since 0.0.1. Stability: experimental.

When the relayer relays: on `flush` only, on every new source block, or after a delay counted in source blocks or
chain seconds (`devnet.clock.advance` moves it).

```ts
type Mode =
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
```

### Origin

Since 0.0.1. Stability: experimental.

Where a message was emitted.

```ts
interface Origin {
  readonly chain: string
  readonly blockNumber: bigint
  readonly blockHash: Hex
  readonly transactionHash: Hex
  readonly logIndex: number
  readonly timestamp: bigint
}
```

### Proposal

Since 0.0.1. Stability: experimental.

A devnet proposal of an L2 output root, for the proven withdrawal tier.

```ts
interface Proposal {
  readonly gameIndex: bigint
  readonly game: Address
  readonly rootClaim: Hex
  readonly l2BlockNumber: bigint
}
```

### Service

Since 0.0.1. Stability: experimental.

The relayer, on `devnet.relayer`.

```ts
interface Service<RouteId extends string = string> {
  readonly routes: ReadonlyArray<RouteId>
  readonly flush: (
    options?: { readonly route?: RouteId | ReadonlyArray<RouteId> | undefined }
  ) => Effect.Effect<ReadonlyArray<Delivery<RouteId>>, DevnetError.DevnetError>
  readonly scan: (
    options?: { readonly route?: RouteId | ReadonlyArray<RouteId> | undefined }
  ) => Effect.Effect<ReadonlyArray<Message<RouteId>>, DevnetError.DevnetError>
  readonly pending: (filter?: MessageFilter<RouteId>) => Effect.Effect<ReadonlyArray<Message<RouteId>>>
  readonly messages: (filter?: MessageFilter<RouteId>) => Effect.Effect<ReadonlyArray<Message<RouteId>>>
  readonly deliver: (message: Message<RouteId> | Hex) => Effect.Effect<Delivery<RouteId>, DevnetError.DevnetError>
  readonly drop: (
    message: Message<RouteId> | Hex,
    options?: { readonly reason?: string | undefined }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly waitFor: (
    filter: MessageFilter<RouteId>,
    options: { readonly timeout: Duration.Input }
  ) => Effect.Effect<Message<RouteId>, DevnetError.DevnetError>
  readonly mode: Effect.Effect<Mode>
  readonly setMode: (mode: Mode) => Effect.Effect<void>
  readonly events: Stream.Stream<Event<RouteId>>
  readonly propose: (
    options: { readonly route: RouteId; readonly l2BlockNumber?: bigint | undefined }
  ) => Effect.Effect<Proposal, DevnetError.DevnetError>
}
```

**Members**

- `flush`: Scans and delivers until nothing new appears; every delivery made, in order.
- `scan`: Scans the routes without delivering; the messages it observed.
- `deliver`: Delivers one message now, whatever the mode and its delay.
- `drop`: Never delivers a message.
- `waitFor`: Waits for a message matching the filter, from the event stream; fails with `RelayFailed` at the timeout.
- `propose`: Proposes an L2 output root on the L1 of a proven-tier withdrawal route.
