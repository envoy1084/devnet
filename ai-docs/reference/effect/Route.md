# devnet/effect/Route

Routes: how the relayer moves one kind of message from one chain to another.

A route watches one event on its source chain, decodes each log into a message, and plans how to deliver it on its
destination: a raw transaction (such as an OP Stack `0x7E` deposit), a call signed by the relayer's key, a call
from an impersonated address bracketed by storage writes, an anvil admin method, or a sequence of those. The
first-party routes (`opDeposits`, `opWithdrawals`, `superchainInterop`, `arbitrumMessaging`) are routes like any
other; `route(...)` in `devnet/modules/relayer` makes your own.

```ts
import { Route } from "devnet/effect"
```

Since 0.0.1. Stability: experimental.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Guards](#guards) · [Models](#models) · [Plans](#plans) · [Utility types](#utility-types)

## Constructors

### make

Since 0.0.1. Stability: experimental.

Makes a route.

```ts
declare function make<const Id extends string, Message, const Chains extends string = string>(
  definition: Definition<Id, Message, Chains>
): Route<Id, Message, Chains>
```

**Example** (A mailbox bridge)

```ts
import { Route } from "devnet/effect"
import { parseAbiItem } from "viem"

declare const mailbox: `0x${string}`

const mail = Route.make({
  id: "l1->app",
  source: "l1",
  destination: "app",
  watch: { address: mailbox, event: parseAbiItem("event Dispatch(address to, bytes data)") },
  decode: (log) => log.args as { readonly to: `0x${string}`; readonly data: `0x${string}` },
  plan: (message) => Route.DeliveryPlan.Call({ to: message.to, data: message.data })
})
```

## Guards

### isRoute

Since 0.0.1. Stability: experimental.

Checks whether a value is a route.

```ts
declare function isRoute(u: unknown): u is Any
```

## Models

### Any

Since 0.0.1. Stability: experimental.

Any route.

```ts
type Any = Route<string, any, string>
```

### Context

Since 0.0.1. Stability: experimental.

What a route's functions get: its chains and the relayer's key, which is funded on every destination.

```ts
interface Context {
  readonly source: Endpoint
  readonly destination: Endpoint
  readonly relayer: PrivateKeyAccount
  readonly chain: (name: string) => Endpoint
}
```

**Members**

- `chain`: Any chain of the devnet, by name.

### Definition

Since 0.0.1. Stability: experimental.

What `make` takes.

```ts
interface Definition<Id extends string, Message, Chains extends string = string> {
  readonly id: Id
  readonly source: Chains
  readonly destination: Chains
  readonly watch: {
    readonly event: AbiEvent
    readonly address: Address | ReadonlyArray<Address> | ((context: Context) => Address | ReadonlyArray<Address>)
  }
  readonly decode: (log: WatchedLog, context: Context) => Result<Message | undefined>
  readonly messageId?: ((message: Message, log: WatchedLog) => Hex) | undefined
  readonly validate?: ((message: Message, context: Context) => Effect.Effect<void, DevnetError.DevnetError>) | undefined
  readonly plan: (message: Message, context: Context) => Result<DeliveryPlan>
  readonly setup?: ((context: Context) => Effect.Effect<void, DevnetError.DevnetError>) | undefined
  readonly propose?:
    | ((
      context: Context,
      l2BlockNumber: bigint | undefined
    ) => Effect.Effect<Relayer.Proposal, DevnetError.DevnetError>)
    | undefined
  readonly connect?: ((context: Context) => (() => void) | void) | undefined
  readonly onRevert?:
    | ((
      revert: { readonly selector: Hex | undefined; readonly data: Hex | undefined },
      message: Message
    ) => { readonly park: Hex } | { readonly delivered: true } | undefined)
    | undefined
}
```

**Members**

- `watch`: The event to watch, and the addresses emitting it (or a function of the route's chains for them).
- `decode`: The message a log carries; `undefined` skips the log.
- `messageId`: The message's id; by default the hash of the route id, the transaction hash and the log index.
- `validate`: Checks a message before it is planned; a failure fails its delivery.
- `setup`: Prepares the chains once when the relayer starts (before the devnet's baseline), such as installing contracts
  the route delivers through. Not run in workers that attach to a running devnet.
- `propose`: Proposes an L2 output root on the destination, for routes with a proven tier.
- `connect`: Runs when the relayer starts, in every process (an attached worker too), such as a check added to a chain's
  transport; the function it returns runs when the relayer stops.
- `onRevert`: Turns a delivery's revert into "wait for this other message" (the message is parked and delivered after the
  message it names) or "already delivered" (someone relayed it first).

### Endpoint

Since 0.0.1. Stability: experimental.

A chain a route reads or writes.

```ts
interface Endpoint {
  readonly name: string
  readonly chainId: number
  readonly handle: Chain.Handle
}
```

### Result

Since 0.0.1. Stability: experimental.

A value, a promise of it, or an effect of it: what a route's functions may return.

```ts
type Result<A> = A | PromiseLike<A> | Effect.Effect<A, unknown>
```

### Route

Since 0.0.1. Stability: experimental.

A route, from `make`.

```ts
interface Route<Id extends string = string, Message = unknown, Chains extends string = string>
  extends Pipeable.Pipeable, Definition<Id, Message, Chains>
{
  readonly [TypeId]: typeof TypeId
}
```

### StorageWrite

Since 0.0.1. Stability: experimental.

A storage write of an `Impersonated` plan.

```ts
interface StorageWrite {
  readonly address: Address
  readonly slot: Hex
  readonly value: Hex
}
```

### WatchedLog

Since 0.0.1. Stability: experimental.

A log a route watches, decoded with its event.

```ts
type WatchedLog = Log<bigint, number, false, AbiEvent, true> & {
  readonly args: Readonly<Record<string, unknown>>
}
```

## Plans

### Admin

Since 0.0.1. Stability: experimental.

An anvil admin method, without a transaction.

```ts
interface Admin {
  readonly _tag: "Admin"
  readonly method: "anvil_setBalance" | "anvil_addBalance" | "anvil_setStorageAt" | "anvil_setCode"
  readonly params: ReadonlyArray<unknown>
}
```

### Call

Since 0.0.1. Stability: experimental.

A call signed by the relayer's key.

```ts
interface Call {
  readonly _tag: "Call"
  readonly to: Address
  readonly data: Hex
  readonly value?: bigint | undefined
  readonly gas?: bigint | undefined
  readonly accessList?: AccessList | undefined
}
```

### DeliveryPlan

Since 0.0.1. Stability: experimental.

Constructors of delivery plans.

```ts
const DeliveryPlan = {
  RawTransaction: (fields: Omit<RawTransaction, "_tag">): RawTransaction => ({ _tag: "RawTransaction", ...fields }),
  Call: (fields: Omit<Call, "_tag">): Call => ({ _tag: "Call", ...fields }),
  Impersonated: (fields: Omit<Impersonated, "_tag">): Impersonated => ({ _tag: "Impersonated", ...fields }),
  Admin: (fields: Omit<Admin, "_tag">): Admin => ({ _tag: "Admin", ...fields }),
  Sequence: (plans: ReadonlyArray<DeliveryPlan>): Sequence => ({ _tag: "Sequence", plans })
}
```

### DeliveryPlan (type)

Since 0.0.1. Stability: experimental.

How a message is delivered on its destination.

```ts
type DeliveryPlan = RawTransaction | Call | Impersonated | Admin | Sequence
```

### Impersonated

Since 0.0.1. Stability: experimental.

A call from an impersonated address (funded for gas), with storage written before it and after it whether it
succeeds or not, such as an OP portal's `l2Sender` while it relays a withdrawal.

```ts
interface Impersonated {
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
```

### RawTransaction

Since 0.0.1. Stability: experimental.

A raw signed (or unsigned deposit) transaction, sent as is.

```ts
interface RawTransaction {
  readonly _tag: "RawTransaction"
  readonly serialized: Hex
}
```

### Sequence

Since 0.0.1. Stability: experimental.

Several plans, in order; the delivery's receipt is the last transaction's.

```ts
interface Sequence {
  readonly _tag: "Sequence"
  readonly plans: ReadonlyArray<DeliveryPlan>
}
```

## Utility types

### ChainsOf

Since 0.0.1. Stability: experimental.

The chains routes read or write, including routes in nested arrays.

```ts
type ChainsOf<Routes> = Routes extends ReadonlyArray<infer R>
  ? R extends ReadonlyArray<infer N> ? N extends Route<string, any, infer C> ? C : never
  : R extends Route<string, any, infer C> ? C
  : never
  : never
```

### IdsOf

Since 0.0.1. Stability: experimental.

The ids of routes, including routes in nested arrays (`superchainInterop` returns several).

```ts
type IdsOf<Routes> = Routes extends ReadonlyArray<infer R> ?
  R extends ReadonlyArray<infer N> ? N extends Any ? N["id"] : never
  : R extends Any ? R["id"]
  : never
  : never
```
