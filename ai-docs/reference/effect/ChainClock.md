# devnet/effect/ChainClock

The devnet clock: chain time as a pure function of what tests do.

Every chain starts at a pinned timestamp (or at the wall clock of the start, with the devnet option
`genesisTimestamp: "now"`) and advances a fixed interval per block, so block `n` is at the genesis time plus `n`
intervals, whatever the wall clock says. `advance` and `warp` move every chain of a devnet to one
shared timestamp by mining a block on each. `layerFollowChain` gives Effect code a `Clock` that reads chain time,
so `DateTime.now` in the code under test agrees with `block.timestamp`.

```ts
import { ChainClock } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Combinators](#combinators) · [Getters](#getters) · [Layers](#layers) · [Models](#models)

## Combinators

### advance

Since 0.0.1. Stability: unstable.

Mines one block on every chain at the latest timestamp of all chains plus `by`, and returns that timestamp. With
`mine: false`, only sets the next block's timestamp.

**Details**

`by` is a `Span` of whole seconds (`InvalidConfig` otherwise): `"1 day"`, `Duration.hours(2)`, `{ minutes: 5 }`. A
bare number is refused, because Effect reads it as milliseconds. After it, every chain is at the same timestamp;
between moves each chain advances by its own interval per block.

```ts
declare function advance<D extends Devnet.Devnet.Any>(
  devnet: D,
  by: Span,
  options?: { readonly mine?: boolean | undefined }
): Effect.Effect<bigint, DevnetError.DevnetError, Service<D>>
```

**Example** (A day later on every chain)

```ts
const later = yield * ChainClock.advance(Local, "1 day")
```

### simulateAt

Since 0.0.1. Stability: unstable.

Runs calls on one chain as if in the next block at a chosen time (`at` seconds, or `advance` seconds after the
latest block), without mining, changing state or moving the clock.

```ts
declare function simulateAt<
  D extends Devnet.Devnet.Any,
  const K extends Devnet.Devnet.ChainName<D>,
  const calls extends ReadonlyArray<unknown>
>(
  devnet: D,
  chain: K,
  options: SimulateAtOptions<calls>
): Effect.Effect<SimulateAtResult<calls>, DevnetError.DevnetError, ChainServiceIds<Devnet.Devnet.Identifier<D>, K>>
```

### sync

Since 0.0.1. Stability: unstable.

Reads every chain's latest timestamp again, for the synchronous reads of `layerFollowChain`'s clock.

```ts
declare function sync<D extends Devnet.Devnet.Any>(devnet: D): Effect.Effect<void, DevnetError.DevnetError, Service<D>>
```

### warp

Since 0.0.1. Stability: unstable.

Mines one block on every chain at exactly `to`; fails with `ClockBackwards` if any chain is already there or
past it.

```ts
declare function warp<D extends Devnet.Devnet.Any>(
  devnet: D,
  to: bigint | DateTime.DateTime,
  options?: { readonly mine?: boolean | undefined }
): Effect.Effect<void, DevnetError.DevnetError, Service<D>>
```

## Getters

### now

Since 0.0.1. Stability: unstable.

The latest (or pending) block timestamp of a chain, the first declared one by default, in seconds.

```ts
declare function now<D extends Devnet.Devnet.Any>(
  devnet: D,
  options?: { readonly chain?: Devnet.Devnet.ChainName<D> | undefined; readonly at?: "latest" | "pending" | undefined }
): Effect.Effect<bigint, DevnetError.DevnetError, Service<D>>
```

## Layers

### layerFollowChain

Since 0.0.1. Stability: unstable.

Provides an Effect `Clock` that reads a chain's time: `DateTime.now` and `Clock.currentTimeMillis` return its
latest block timestamp. Sleeping and monotonic time stay real, so timeouts and schedules keep working.

**Gotchas**

It replaces `TestClock`, so tests using it run with `it.live`. Its effectful reads send a request (a failed one is
a defect); its synchronous reads (`currentTimeMillisUnsafe`, used by loggers and caches) return the last timestamp
seen.

```ts
declare function layerFollowChain<D extends Devnet.Devnet.Any>(
  devnet: D,
  options?: { readonly chain?: Devnet.Devnet.ChainName<D> | undefined; readonly at?: "latest" | "pending" | undefined }
): Layer.Layer<never, never, Service<D>>
```

## Models

### Span

Since 0.0.1. Stability: unstable.

A span of chain time: a `Duration`, `"1 day"`, `{ hours: 2 }` or `[seconds, nanos]`, never a bare number.

```ts
type Span = Exclude<Duration.Input, number | bigint | "Infinity" | "-Infinity">
```
