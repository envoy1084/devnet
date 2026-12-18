# devnet/effect/Isolation

Isolation: everything a devnet snapshots and reverts together.

A snapshot of the chains alone is not enough when other parts of the devnet hold state about them: a bundler's
mempool, a relayer's queue, a module's caches. Each of those is a `Participant` registered with the devnet's
`Registry`, which knows the order they are paused, snapshotted and reverted in. Plan 010's snapshots are built on
it, and its baseline is taken by an `OnReady` hook.

```ts
import { Isolation } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Models](#models) · [References](#references) · [Services](#services)

## Constructors

### make

Since 0.0.1. Stability: unstable.

Creates an empty registry for the current scope; closing the scope ends its invalidation stream.

```ts
declare const make: Effect.Effect<Registry, never, Scope.Scope>
```

## Models

### Invalidation

Since 0.0.1. Stability: unstable.

Why snapshots taken before are no longer valid for a chain (or for every chain, when `chain` is `undefined`).

```ts
interface Invalidation {
  readonly chain: string | undefined
  readonly cause: "restart" | "crash" | "manual"
}
```

### OnReadyHook

Since 0.0.1. Stability: unstable.

A hook run once the devnet is ready, and again after each invalidation, such as the one that takes the baseline
snapshot.

```ts
type OnReadyHook = (registry: Registry) => Effect.Effect<void, DevnetError.DevnetError>
```

### Participant

Since 0.0.1. Stability: unstable.

Something with state that has to be snapshotted and reverted with the chains.

```ts
interface Participant {
  readonly identifier: string
  readonly kind: "chain" | "bundler" | "module" | "relayer" | "custom"
  readonly chains: ReadonlyArray<string>
  readonly snapshot: Effect.Effect<unknown, DevnetError.DevnetError>
  readonly revert: (token: unknown) => Effect.Effect<void, DevnetError.DevnetError>
  readonly quiesce?: Effect.Effect<void, DevnetError.DevnetError, Scope.Scope> | undefined
}
```

**Members**

- `identifier`: Unique in a devnet, such as `"chain/app"`, `"bundler/app"` or `"module/app/feeds"`.
- `chains`: The chains whose state it mirrors.
- `snapshot`: Takes a snapshot and returns its token.
- `revert`: Reverts to a token from `snapshot`; the token stays usable.
- `quiesce`: Pauses it until the scope closes, so nothing moves while the chains are snapshotted or reverted.

### Registry

Since 0.0.1. Stability: unstable.

The participants of one devnet and the invalidations of its snapshots.

```ts
interface Registry {
  readonly register: (participant: Participant) => Effect.Effect<void, never, Scope.Scope>
  readonly participants: Effect.Effect<ReadonlyArray<Participant>>
  readonly invalidate: (invalidation: Invalidation) => Effect.Effect<void>
  readonly subscribe: Effect.Effect<PubSub.Subscription<Invalidation>, never, Scope.Scope>
}
```

**Members**

- `register`: Adds a participant until the scope closes.
- `participants`: Chains first, in the order they registered, then the others in the order they registered.
- `subscribe`: Subscribes to invalidations until the scope closes. The subscription exists once the effect completes, so every
  invalidation after that is received.

## References

### OnReady

Since 0.0.1. Stability: unstable.

The hooks `Devnet.layer` runs, in order, after startup and after each invalidation. None by default. A failing
hook fails the layer.

```ts
declare const OnReady: Context.Reference<ReadonlyArray<OnReadyHook>>
```

## Services

### registry

Since 0.0.1. Stability: unstable.

The isolation registry of a running devnet, provided by `Devnet.layer`.

```ts
declare function registry<D extends AnyDevnet>(devnet: D): Context.Service<IsolationServiceId<IdOf<D>>, Registry>
```
