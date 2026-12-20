/**
 * @since 0.0.1
 */
import * as DateTime from "effect/DateTime"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Semaphore from "effect/Semaphore"

import type * as Chain from "../Chain.ts"
import * as DevnetError from "../DevnetError.ts"
import { request } from "./chainUse.ts"

/**
 * A span of chain time: an Effect `Duration`, a string such as `"1 day"` or `"90 seconds"`, an object such as
 * `{ hours: 2 }`, or a `[seconds, nanos]` pair. A bare number or bigint is not one: Effect reads them as milliseconds
 * and nanoseconds, which for chain time (counted in seconds) is almost always a mistake.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Span = Exclude<Duration.Input, number | bigint | "Infinity" | "-Infinity">

/**
 * One clock for every chain of a devnet.
 *
 * @since 0.0.1
 */
export interface DevnetClock {
  /** The latest (or pending) block timestamp of a chain, the first declared one by default, in seconds. */
  readonly now: (
    options?: { readonly chain?: string | undefined; readonly at?: "latest" | "pending" | undefined }
  ) => Effect.Effect<bigint, DevnetError.DevnetError>
  /**
   * Moves every chain (or only `chain`) to one block at the latest timestamp of those chains plus `by`, and returns
   * it.
   */
  readonly advance: (
    by: Span,
    options?: { readonly mine?: boolean | undefined; readonly chain?: string | undefined }
  ) => Effect.Effect<bigint, DevnetError.DevnetError>
  /** Moves every chain (or only `chain`) to one block at exactly `to` (seconds, or a `DateTime`). */
  readonly warp: (
    to: bigint | DateTime.DateTime,
    options?: { readonly mine?: boolean | undefined; readonly chain?: string | undefined }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  /** Reads every chain's latest timestamp again. */
  readonly sync: Effect.Effect<void, DevnetError.DevnetError>
  /** The seconds between a chain's blocks, as configured. */
  readonly interval: (chain: string) => number | "wall-clock"
  /** The last timestamp seen on a chain, without a request. */
  readonly observed: (chain: string) => bigint
}

/**
 * The clock of one chain: the devnet clock's moves, for that chain only.
 *
 * @since 0.0.1
 */
export interface ChainClock {
  /** The chain's latest (or pending) block timestamp, in seconds. */
  readonly now: (
    options?: { readonly at?: "latest" | "pending" | undefined }
  ) => Effect.Effect<bigint, DevnetError.DevnetError>
  /** Mines one block on this chain at its latest timestamp plus `by`, and returns it. */
  readonly advance: (
    by: Span,
    options?: { readonly mine?: boolean | undefined }
  ) => Effect.Effect<bigint, DevnetError.DevnetError>
  /** Mines one block on this chain at exactly `to` (seconds, or a `DateTime`). */
  readonly warp: (
    to: bigint | DateTime.DateTime,
    options?: { readonly mine?: boolean | undefined }
  ) => Effect.Effect<void, DevnetError.DevnetError>
}

const invalid = (description: string) =>
  new DevnetError.DevnetError({
    module: "ChainClock",
    method: "advance",
    reason: new DevnetError.InvalidConfig({ path: "by", description })
  })

const backwards = (chain: string, latest: bigint, target: bigint) =>
  new DevnetError.DevnetError({
    module: "ChainClock",
    method: "warp",
    chain,
    reason: new DevnetError.ClockBackwards({ chain, latest, target })
  })

/**
 * The clock of a devnet's chains. Time only moves with blocks: a pinned start, a fixed interval, and `advance` and
 * `warp`, which mine every chain (or the one named) to one shared timestamp. The wall clock is never read.
 *
 * @internal
 */
export const makeClock = (
  chains: ReadonlyArray<
    { readonly name: string; readonly handle: Chain.Handle; readonly interval: number | "wall-clock" }
  >
): DevnetClock => {
  // Each move must read the heads after the previous move has mined on every chain.
  const moves = Semaphore.makeUnsafe(1)
  const observed = new Map<string, bigint>()
  const byName = new Map(chains.map((chain) => [chain.name, chain]))
  const chainOf = (name: string | undefined) => (name === undefined ? chains[0]! : byName.get(name)!)

  const latest = (chain: (typeof chains)[number], at: "latest" | "pending" = "latest") =>
    Effect.map(chain.handle.use((client) => client.getBlock({ blockTag: at })), (block) => {
      if (at === "latest") observed.set(chain.name, block.timestamp)
      return block.timestamp
    })

  type MoveOptions = { readonly mine?: boolean | undefined; readonly chain?: string | undefined }
  const moved = (options: MoveOptions | undefined) => (options?.chain === undefined ? chains : [chainOf(options.chain)])

  const warp = Effect.fnUntraced(
    function*(to: bigint | DateTime.DateTime, options?: MoveOptions) {
      const target = typeof to === "bigint" ? to : BigInt(Math.floor(DateTime.toEpochMillis(to) / 1000))
      const selected = moved(options)
      const heads = yield* Effect.forEach(selected, (chain) => latest(chain), { concurrency: "unbounded" })
      const ahead = selected.findIndex((_, index) => heads[index]! >= target)
      if (ahead !== -1) return yield* backwards(selected[ahead]!.name, heads[ahead]!, target)
      yield* Effect.forEach(selected, (chain) =>
        options?.mine === false
          ? request(chain.handle.client, "evm_setNextBlockTimestamp", [Number(target)])
          : Effect.andThen(
            request(chain.handle.client, "evm_mine", [{ timestamp: Number(target) }]),
            Effect.sync(() => observed.set(chain.name, target))
          ), { concurrency: "unbounded", discard: true })
    },
    Effect.withSpan("ChainClock.warp")
  )

  const advance = Effect.fnUntraced(function*(by: Span, options?: MoveOptions) {
    // The type refuses bare numbers; JavaScript callers get the same answer at run time.
    const given: unknown = by
    if (typeof given === "number" || typeof given === "bigint") {
      return yield* invalid(
        `a bare ${typeof given} is ambiguous (Effect reads it as ${
          typeof given === "number" ? "milliseconds" : "nanoseconds"
        }); ` +
          `write "${given} seconds", "1 day" or Duration.seconds(${given})`
      )
    }
    const span = Duration.fromInput(by)
    if (span._tag === "None") {
      return yield* invalid(`${JSON.stringify(by)} is not a duration; write one such as "1 day"`)
    }
    const millis = Duration.toMillis(span.value)
    if (!(millis > 0) || millis % 1000 !== 0) {
      return yield* invalid(`a clock moves by whole seconds; ${Duration.format(span.value)} is not`)
    }
    const heads = yield* Effect.forEach(moved(options), (chain) => latest(chain), { concurrency: "unbounded" })
    const target = heads.reduce((max, head) => (head > max ? head : max), BigInt(0)) + BigInt(millis / 1000)
    yield* warp(target, options)
    return target
  })

  return {
    now: (options) => latest(chainOf(options?.chain), options?.at),
    warp: (to, options) => moves.withPermit(warp(to, options)),
    advance: (by, options) => moves.withPermit(advance(by, options)),
    sync: Effect.forEach(chains, (chain) => latest(chain), { concurrency: "unbounded", discard: true }),
    interval: (chain) => chainOf(chain).interval,
    observed: (chain) => observed.get(chain) ?? BigInt(0)
  }
}

/**
 * One chain's view of a devnet clock: its moves share the devnet clock's queue, so they never interleave with a
 * move of every chain.
 *
 * @internal
 */
export const chainClock = (clock: DevnetClock, chain: string): ChainClock => ({
  now: (options) => clock.now({ chain, at: options?.at }),
  advance: (by, options) => clock.advance(by, { mine: options?.mine, chain }),
  warp: (to, options) => clock.warp(to, { mine: options?.mine, chain })
})
