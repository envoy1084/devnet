/**
 * Isolation: everything a devnet snapshots and reverts together.
 *
 * A snapshot of the chains alone is not enough when other parts of the devnet hold state about them: a bundler's
 * mempool, a relayer's queue, a module's caches. Each of those is a `Participant` registered with the devnet's
 * `Registry`, which knows the order they are paused, snapshotted and reverted in. Plan 010's snapshots are built on
 * it, and its baseline is taken by an `OnReady` hook.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as PubSub from "effect/PubSub"
import * as Ref from "effect/Ref"
import type * as Scope from "effect/Scope"

import type * as DevnetError from "./DevnetError.ts"
import { type AnyDevnet, isolationKey, keyFor } from "./internal/declaration.ts"
import type { IdOf, IsolationServiceId } from "./internal/surface.ts"

/**
 * Something with state that has to be snapshotted and reverted with the chains.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Participant {
  /** Unique in a devnet, such as `"chain/app"`, `"bundler/app"` or `"module/app/feeds"`. */
  readonly identifier: string
  readonly kind: "chain" | "bundler" | "module" | "relayer" | "custom"
  /** The chains whose state it mirrors. */
  readonly chains: ReadonlyArray<string>
  /** Takes a snapshot and returns its token. */
  readonly snapshot: Effect.Effect<unknown, DevnetError.DevnetError>
  /** Reverts to a token from `snapshot`; the token stays usable. */
  readonly revert: (token: unknown) => Effect.Effect<void, DevnetError.DevnetError>
  /** Pauses it until the scope closes, so nothing moves while the chains are snapshotted or reverted. */
  readonly quiesce?: Effect.Effect<void, DevnetError.DevnetError, Scope.Scope> | undefined
}

/**
 * Why snapshots taken before are no longer valid for a chain (or for every chain, when `chain` is `undefined`).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Invalidation {
  readonly chain: string | undefined
  readonly cause: "restart" | "crash" | "manual"
}

/**
 * The participants of one devnet and the invalidations of its snapshots.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Registry {
  /** Adds a participant until the scope closes. */
  readonly register: (participant: Participant) => Effect.Effect<void, never, Scope.Scope>
  /** Chains first, in the order they registered, then the others in the order they registered. */
  readonly participants: Effect.Effect<ReadonlyArray<Participant>>
  readonly invalidate: (invalidation: Invalidation) => Effect.Effect<void>
  /**
   * Subscribes to invalidations until the scope closes. The subscription exists once the effect completes, so every
   * invalidation after that is received.
   */
  readonly subscribe: Effect.Effect<PubSub.Subscription<Invalidation>, never, Scope.Scope>
}

/**
 * A hook run once the devnet is ready, and again after each invalidation, such as the one that takes the baseline
 * snapshot.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type OnReadyHook = (registry: Registry) => Effect.Effect<void, DevnetError.DevnetError>

/**
 * The hooks `Devnet.layer` runs, in order, after startup and after each invalidation. None by default. A failing
 * hook fails the layer.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const OnReady: Context.Reference<ReadonlyArray<OnReadyHook>> = Context.Reference<ReadonlyArray<OnReadyHook>>(
  "devnet/Isolation/OnReady",
  { defaultValue: () => [] }
)

/**
 * Creates an empty registry for the current scope; closing the scope ends its invalidation stream.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const make: Effect.Effect<Registry, never, Scope.Scope> = Effect.gen(function*() {
  const registered = yield* Ref.make<ReadonlyArray<Participant>>([])
  const events = yield* Effect.acquireRelease(PubSub.unbounded<Invalidation>(), PubSub.shutdown)
  return {
    register: (participant) =>
      Effect.acquireRelease(
        Ref.update(registered, (all) => [...all, participant]),
        () => Ref.update(registered, (all) => all.filter((other) => other !== participant))
      ),
    participants: Effect.map(Ref.get(registered), (all) => [
      ...all.filter((participant) => participant.kind === "chain"),
      ...all.filter((participant) => participant.kind !== "chain")
    ]),
    invalidate: (invalidation) => PubSub.publish(events, invalidation).pipe(Effect.asVoid),
    subscribe: PubSub.subscribe(events)
  }
})

/**
 * The isolation registry of a running devnet, provided by `Devnet.layer`.
 *
 * @stability unstable
 * @category services
 * @since 0.0.1
 */
export const registry = <D extends AnyDevnet>(devnet: D): Context.Service<IsolationServiceId<IdOf<D>>, Registry> =>
  keyFor(isolationKey(devnet.identifier)) as never
