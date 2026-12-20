/**
 * The devnet clock: chain time as a pure function of what tests do.
 *
 * Every chain starts at a pinned timestamp (or at the wall clock of the start, with the devnet option
 * `genesisTimestamp: "now"`) and advances a fixed interval per block, so block `n` is at the genesis time plus `n`
 * intervals, whatever the wall clock says. `advance` and `warp` move every chain of a devnet to one
 * shared timestamp by mining a block on each; with `chain`, or through a chain handle's `clock`, they move that chain
 * alone and leave it ahead of the others on purpose. `layerFollowChain` gives Effect code a `Clock` that reads chain
 * time, so `DateTime.now` in the code under test agrees with `block.timestamp`.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Clock from "effect/Clock"
import type * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import type { SimulateAtOptions, SimulateAtResult } from "../viem/actions/simulateAt.ts"
import * as Devnet from "./Devnet.ts"
import type * as DevnetError from "./DevnetError.ts"
import type { ChainClock, Span } from "./internal/chainClock.ts"
import type { ChainServiceIds, DevnetServiceId } from "./internal/surface.ts"

type Service<D extends Devnet.Devnet.Any> = DevnetServiceId<Devnet.Devnet.Identifier<D>>

export type {
  /**
   * The clock of one chain, as `clock` on a chain handle: `now`, and `advance` and `warp` that move that chain alone.
   *
   * **Details**
   *
   * A move of one chain leaves it ahead of the others; the next devnet-wide `advance` or `warp` aligns them again.
   * It waits for any devnet-wide move in progress, so the two never interleave.
   *
   * **Example** (A day later on one chain)
   *
   * ```ts
   * const l1 = yield* Devnet.chain(Local, "l1")
   * const later = yield* l1.clock.advance("1 day")
   * ```
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  ChainClock,
  /**
   * A span of chain time: a `Duration`, `"1 day"`, `{ hours: 2 }` or `[seconds, nanos]`, never a bare number.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  Span
}
/**
 * The latest (or pending) block timestamp of a chain, the first declared one by default, in seconds.
 *
 * @stability unstable
 * @category getters
 * @since 0.0.1
 */
export const now = <D extends Devnet.Devnet.Any>(
  devnet: D,
  options?: { readonly chain?: Devnet.Devnet.ChainName<D> | undefined; readonly at?: "latest" | "pending" | undefined }
): Effect.Effect<bigint, DevnetError.DevnetError, Service<D>> =>
  Effect.flatMap(Devnet.tag(devnet), (handle) => handle.clock.now(options))

/**
 * Mines one block on every chain at the latest timestamp of all chains plus `by`, and returns that timestamp. With
 * `mine: false`, only sets the next block's timestamp; with `chain`, moves that chain alone.
 *
 * **Details**
 *
 * `by` is a `Span` of whole seconds (`InvalidConfig` otherwise): `"1 day"`, `Duration.hours(2)`, `{ minutes: 5 }`. A
 * bare number is refused, because Effect reads it as milliseconds. After it, every chain is at the same timestamp;
 * between moves each chain advances by its own interval per block. With `chain`, the target is that chain's latest
 * timestamp plus `by`, and the other chains stay where they are: the chain is ahead of them until the next move of
 * every chain.
 *
 * **Example** (A day later on every chain)
 *
 * ```ts
 * const later = yield* ChainClock.advance(Local, "1 day")
 * ```
 *
 * **Example** (An hour later on one chain)
 *
 * ```ts
 * const ahead = yield* ChainClock.advance(Local, "1 hour", { chain: "op" })
 * ```
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const advance = <D extends Devnet.Devnet.Any>(
  devnet: D,
  by: Span,
  options?: { readonly mine?: boolean | undefined; readonly chain?: Devnet.Devnet.ChainName<D> | undefined }
): Effect.Effect<bigint, DevnetError.DevnetError, Service<D>> =>
  Effect.flatMap(Devnet.tag(devnet), (handle) => handle.clock.advance(by, options))

/**
 * Mines one block on every chain (or only `chain`) at exactly `to`; fails with `ClockBackwards` if a chain it moves
 * is already there or past it.
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const warp = <D extends Devnet.Devnet.Any>(
  devnet: D,
  to: bigint | DateTime.DateTime,
  options?: { readonly mine?: boolean | undefined; readonly chain?: Devnet.Devnet.ChainName<D> | undefined }
): Effect.Effect<void, DevnetError.DevnetError, Service<D>> =>
  Effect.flatMap(Devnet.tag(devnet), (handle) => handle.clock.warp(to, options))

/**
 * Reads every chain's latest timestamp again, for the synchronous reads of `layerFollowChain`'s clock.
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const sync = <D extends Devnet.Devnet.Any>(
  devnet: D
): Effect.Effect<void, DevnetError.DevnetError, Service<D>> =>
  Effect.flatMap(Devnet.tag(devnet), (handle) => handle.clock.sync)

/**
 * Provides an Effect `Clock` that reads a chain's time: `DateTime.now` and `Clock.currentTimeMillis` return its
 * latest block timestamp. Sleeping and monotonic time stay real, so timeouts and schedules keep working.
 *
 * **Gotchas**
 *
 * It replaces `TestClock`, so tests using it run with `it.live`. Its effectful reads send a request (a failed one is
 * a defect); its synchronous reads (`currentTimeMillisUnsafe`, used by loggers and caches) return the last timestamp
 * seen.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layerFollowChain = <D extends Devnet.Devnet.Any>(
  devnet: D,
  options?: { readonly chain?: Devnet.Devnet.ChainName<D> | undefined; readonly at?: "latest" | "pending" | undefined }
): Layer.Layer<never, never, Service<D>> =>
  Layer.effect(
    Clock.Clock,
    Effect.gen(function*() {
      const { clock } = yield* Devnet.tag(devnet)
      const real = yield* Clock.Clock
      const chain = options?.chain ?? Object.keys(devnet.chains)[0]!
      const seconds = Effect.orDie(clock.now({ chain, at: options?.at }))
      yield* Effect.orDie(clock.sync)
      return {
        currentTimeMillis: Effect.map(seconds, (value) => Number(value) * 1000),
        currentTimeNanos: Effect.map(seconds, (value) => value * BigInt(1_000_000_000)),
        currentTimeMillisUnsafe: () => Number(clock.observed(chain)) * 1000,
        currentTimeNanosUnsafe: () => clock.observed(chain) * BigInt(1_000_000_000),
        monotonicTimeNanos: real.monotonicTimeNanos,
        monotonicTimeNanosUnsafe: () => real.monotonicTimeNanosUnsafe(),
        sleep: (duration) => real.sleep(duration)
      } satisfies Clock.Clock
    })
  ) as never

/**
 * Runs calls on one chain as if in the next block at a chosen time (`at` seconds, or `advance` seconds after the
 * latest block), without mining, changing state or moving the clock.
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const simulateAt = <
  D extends Devnet.Devnet.Any,
  const K extends Devnet.Devnet.ChainName<D>,
  const calls extends ReadonlyArray<unknown>
>(
  devnet: D,
  chain: K,
  options: SimulateAtOptions<calls>
): Effect.Effect<SimulateAtResult<calls>, DevnetError.DevnetError, ChainServiceIds<Devnet.Devnet.Identifier<D>, K>> =>
  Effect.flatMap(Devnet.chain(devnet, chain), (handle) => handle.simulateAt(options))
