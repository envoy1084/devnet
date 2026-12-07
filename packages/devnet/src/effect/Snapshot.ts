/**
 * Snapshots: the devnet rewound instead of restarted.
 *
 * A devnet takes a baseline snapshot once it is ready (after its modules and `Isolation.OnReady` hooks); `reset`
 * comes back to it in about a millisecond per chain. A snapshot covers every chain and every isolation participant
 * (bundlers, relayers, module state), taken chains first and reverted chains last. Reverting waits, bounded by
 * `QuiesceTimeout`, for the devnet's requests in flight, so a write a test left unawaited fails the revert instead of
 * landing on the next test's state. A chain broken behind devnet's back (`anvil_reset`) is reloaded in place from the
 * baseline by the next `reset`.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Predicate from "effect/Predicate"
import type * as Scope from "effect/Scope"

import type * as Context from "effect/Context"
import * as Devnet from "./Devnet.ts"
import type * as DevnetError from "./DevnetError.ts"
import {
  QuiesceTimeout as QuiesceTimeoutInternal,
  type SnapshotValue,
  type Stats as StatsValue
} from "./internal/snapshotStore.ts"
import { storeOf } from "./internal/startup.ts"
import type { DevnetServiceId } from "./internal/surface.ts"

/**
 * A snapshot of a devnet: plain data, safe to clone and send to another process.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Snapshot = SnapshotValue

/**
 * The isolation counters of a devnet: snapshots outstanding, reverts, reloads and the participants left dirty.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Stats = StatsValue

type Service<D extends Devnet.Devnet.Any> = DevnetServiceId<Devnet.Devnet.Identifier<D>>

/**
 * How long a revert waits for the devnet's requests in flight to settle (2 seconds by default); past it, the revert
 * fails with `IsolationFailed` naming the requests.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const QuiesceTimeout: Context.Reference<Duration.Input> = QuiesceTimeoutInternal

/**
 * Checks whether a value is a `Snapshot`.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isSnapshot = (u: unknown): u is Snapshot =>
  Predicate.hasProperty(u, "_tag") && u._tag === "Snapshot" && Predicate.hasProperty(u, "id")

/**
 * Takes a snapshot of every chain and isolation participant of a running devnet.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const take = <D extends Devnet.Devnet.Any>(
  devnet: D
): Effect.Effect<Snapshot, DevnetError.DevnetError, Service<D>> =>
  Effect.flatMap(Devnet.tag(devnet), (handle) => handle.snapshot)

/**
 * Reverts a running devnet to a snapshot. The snapshot stays usable; later ones are dropped, and reverting to one
 * of those fails with `SnapshotNotFound`.
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const revert: {
  (
    snapshot: Snapshot
  ): <D extends Devnet.Devnet.Any>(devnet: D) => Effect.Effect<void, DevnetError.DevnetError, Service<D>>
  <D extends Devnet.Devnet.Any>(devnet: D, snapshot: Snapshot): Effect.Effect<void, DevnetError.DevnetError, Service<D>>
} = dual(
  2,
  <D extends Devnet.Devnet.Any>(devnet: D, snapshot: Snapshot) =>
    Effect.flatMap(Devnet.tag(devnet), (handle) => handle.revert(snapshot))
)

/**
 * Reverts a running devnet to its baseline. Never `anvil_reset`: a chain that cannot be reverted is reloaded in
 * place from the baseline instead (`stats.reloads` counts it).
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const reset = <D extends Devnet.Devnet.Any>(
  devnet: D
): Effect.Effect<void, DevnetError.DevnetError, Service<D>> =>
  Effect.flatMap(Devnet.tag(devnet), (handle) => handle.reset)

/**
 * Takes a snapshot and reverts to it when the scope closes. A failed revert is a defect: the devnet is left marked
 * dirty, and the next `reset` reloads it.
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const scoped = <D extends Devnet.Devnet.Any>(
  devnet: D
): Effect.Effect<Snapshot, DevnetError.DevnetError, Service<D> | Scope.Scope> =>
  Effect.acquireRelease(take(devnet), (snapshot) => Effect.orDie(revert(devnet, snapshot)))

/**
 * Runs an effect and reverts the devnet afterwards, whether it succeeded or not.
 *
 * **Example** (A test that leaves nothing behind)
 *
 * ```ts
 * const test = Effect.gen(function*() {
 *   const l1 = yield* Devnet.chain(Local, "l1")
 *   yield* l1.setBalance({ address, value: 1n })
 * }).pipe(Snapshot.isolated(Local))
 * ```
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const isolated: {
  <D extends Devnet.Devnet.Any>(
    devnet: D
  ): <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E | DevnetError.DevnetError, R | Service<D>>
  <A, E, R, D extends Devnet.Devnet.Any>(
    self: Effect.Effect<A, E, R>,
    devnet: D
  ): Effect.Effect<A, E | DevnetError.DevnetError, R | Service<D>>
} = dual(
  2,
  <A, E, R, D extends Devnet.Devnet.Any>(self: Effect.Effect<A, E, R>, devnet: D) =>
    Effect.scoped(Effect.andThen(scoped(devnet), self))
)

/**
 * A layer that snapshots the devnet when built and reverts when released: built per test
 * (`layer(…, { buildPerTest: true })`), it isolates every test.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layerIsolated = <D extends Devnet.Devnet.Any>(
  devnet: D
): Layer.Layer<never, DevnetError.DevnetError, Service<D>> => Layer.effectDiscard(scoped(devnet))

/**
 * The isolation counters of a running devnet.
 *
 * @stability unstable
 * @category accessors
 * @since 0.0.1
 */
export const stats = <D extends Devnet.Devnet.Any>(devnet: D): Effect.Effect<Stats, never, Service<D>> =>
  Effect.flatMap(
    Devnet.tag(devnet),
    (handle) => storeOf(handle)?.stats ?? Effect.succeed({ outstanding: 0, reverts: 0, reloads: 0, dirty: [] })
  )
