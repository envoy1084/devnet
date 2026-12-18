# devnet/effect/Snapshot

Snapshots: the devnet rewound instead of restarted.

A devnet takes a baseline snapshot once it is ready (after its modules and `Isolation.OnReady` hooks); `reset`
comes back to it in about a millisecond per chain. A snapshot covers every chain and every isolation participant
(bundlers, relayers, module state), taken chains first and reverted chains last. Reverting waits, bounded by
`QuiesceTimeout`, for the devnet's requests in flight, so a write a test left unawaited fails the revert instead of
landing on the next test's state. A chain broken behind devnet's back (`anvil_reset`) is reloaded in place from the
baseline by the next `reset`.

```ts
import { Snapshot } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Combinators](#combinators) · [Constructors](#constructors) · [Getters](#getters) · [Guards](#guards) · [Layers](#layers) · [Models](#models) · [References](#references)

## Combinators

### isolated

Since 0.0.1. Stability: unstable.

Runs an effect and reverts the devnet afterwards, whether it succeeded or not.

```ts
declare function isolated<D extends Devnet.Devnet.Any>(
  devnet: D
): <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E | DevnetError.DevnetError, R | Service<D>>
declare function isolated<A, E, R, D extends Devnet.Devnet.Any>(
  self: Effect.Effect<A, E, R>,
  devnet: D
): Effect.Effect<A, E | DevnetError.DevnetError, R | Service<D>>
```

**Example** (A test that leaves nothing behind)

```ts
const test = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  yield* l1.setBalance({ address, value: 1n })
}).pipe(Snapshot.isolated(Local))
```

### reset

Since 0.0.1. Stability: unstable.

Reverts a running devnet to its baseline. Never `anvil_reset`: a chain that cannot be reverted is reloaded in
place from the baseline instead (`stats.reloads` counts it).

```ts
declare function reset<D extends Devnet.Devnet.Any>(devnet: D): Effect.Effect<void, DevnetError.DevnetError, Service<D>>
```

### revert

Since 0.0.1. Stability: unstable.

Reverts a running devnet to a snapshot. The snapshot stays usable; later ones are dropped, and reverting to one
of those fails with `SnapshotNotFound`.

```ts
declare function revert(
  snapshot: Snapshot
): <D extends Devnet.Devnet.Any>(devnet: D) => Effect.Effect<void, DevnetError.DevnetError, Service<D>>
declare function revert<D extends Devnet.Devnet.Any>(
  devnet: D,
  snapshot: Snapshot
): Effect.Effect<void, DevnetError.DevnetError, Service<D>>
```

### scoped

Since 0.0.1. Stability: unstable.

Takes a snapshot and reverts to it when the scope closes. A failed revert is a defect: the devnet is left marked
dirty, and the next `reset` reloads it.

```ts
declare function scoped<D extends Devnet.Devnet.Any>(
  devnet: D
): Effect.Effect<Snapshot, DevnetError.DevnetError, Service<D> | Scope.Scope>
```

## Constructors

### take

Since 0.0.1. Stability: unstable.

Takes a snapshot of every chain and isolation participant of a running devnet.

```ts
declare function take<D extends Devnet.Devnet.Any>(
  devnet: D
): Effect.Effect<Snapshot, DevnetError.DevnetError, Service<D>>
```

## Getters

### stats

Since 0.0.1. Stability: unstable.

The isolation counters of a running devnet.

```ts
declare function stats<D extends Devnet.Devnet.Any>(devnet: D): Effect.Effect<Stats, never, Service<D>>
```

## Guards

### isSnapshot

Since 0.0.1. Stability: unstable.

Checks whether a value is a `Snapshot`.

```ts
declare function isSnapshot(u: unknown): u is Snapshot
```

## Layers

### layerIsolated

Since 0.0.1. Stability: unstable.

A layer that snapshots the devnet when built and reverts when released: built per test
(`layer(…, { buildPerTest: true })`), it isolates every test.

```ts
declare function layerIsolated<D extends Devnet.Devnet.Any>(
  devnet: D
): Layer.Layer<never, DevnetError.DevnetError, Service<D>>
```

## Models

### Snapshot

Since 0.0.1. Stability: unstable.

A snapshot of a devnet: plain data, safe to clone and send to another process.

```ts
type Snapshot = SnapshotValue
```

### Stats

Since 0.0.1. Stability: unstable.

The isolation counters of a devnet: snapshots outstanding, reverts, reloads and the participants left dirty.

```ts
type Stats = StatsValue
```

## References

### QuiesceTimeout

Since 0.0.1. Stability: unstable.

How long a revert waits for the devnet's requests in flight to settle (2 seconds by default); past it, the revert
fails with `IsolationFailed` naming the requests.

```ts
declare const QuiesceTimeout: Context.Reference<Duration.Input>
```
