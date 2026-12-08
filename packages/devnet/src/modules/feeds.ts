/**
 * Chainlink price feeds for tests: `AggregatorV3Interface` mocks whose price, freshness and pause state are set by
 * writing their storage, so updates mine no block and time does not move.
 *
 * Each feed is a `MockAggregator` (its storage layout is in its source and below). Updated times are chain time,
 * never the wall clock: feeds start at the time of the setup, go stale when a test advances the devnet clock, as on
 * mainnet, and `touch` makes them fresh again. A feed can also sit at a real feed's address (`address`), so code that
 * reads that address on a fork or captured state gets a price the test controls.
 *
 * | Slot | Content                                                                     |
 * | ---- | --------------------------------------------------------------------------- |
 * | 0    | `int256 answer`                                                             |
 * | 1    | `uint256 updatedAt`                                                         |
 * | 2    | `uint256 startedAt`                                                         |
 * | 3    | `uint80 roundId` (bits 0–79), `uint8 decimals` (80–87), `bool paused` (88)  |
 * | 4    | `string description` (at most 31 bytes)                                     |
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { type Address, type Client, encodeFunctionData, type Hex, hexToBigInt } from "viem"
import { getBlock, readContract } from "viem/actions"

import type * as ContractRef from "../effect/ContractRef.ts"
import type * as DevnetError from "../effect/DevnetError.ts"
import { use } from "../effect/internal/chainUse.ts"
import type { SetupContext } from "../effect/internal/setupContextTypes.ts"
import * as SetupModule from "../effect/SetupModule.ts"
import { send } from "../viem/actions/send.ts"
import { request } from "../viem/internal/request.ts"
import { mockAggregator } from "./internal/feeds/bytecode.ts"
import { int256Word, packRound, shortString, slots, unpackRound } from "./internal/feeds/layout.ts"
import { serial } from "./internal/serial.ts"

/**
 * The ABI of the mock feeds.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const mockAggregatorAbi: typeof mockAggregator.abi = mockAggregator.abi

/**
 * A feed: its decimals, first answer, description (the key by default, at most 31 bytes) and, to stand in for a real
 * feed, its address.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface FeedSpec {
  readonly decimals: number
  readonly answer: bigint
  readonly description?: string | undefined
  readonly address?: Address | undefined
}

/**
 * An L2 sequencer-uptime feed (answer `0` when up, `1` when down), at `address` to stand in for the real one.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SequencerSpec {
  readonly address?: Address | undefined
  readonly status?: "up" | "down" | undefined
}

/**
 * What `feeds` leaves on a chain: each feed as a contract under its key, and the sequencer feed when declared.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Data<F, S> =
  & { readonly [P in keyof F & string]: ContractRef.ContractRef<typeof mockAggregatorAbi, P> }
  & ([S] extends [undefined] ? {}
    : { readonly sequencer: ContractRef.ContractRef<typeof mockAggregatorAbi, "sequencer"> })

/**
 * A feed's current round, as `latestRoundData` returns it.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Round {
  readonly roundId: bigint
  readonly answer: bigint
  readonly startedAt: bigint
  readonly updatedAt: bigint
}

/**
 * The helpers of `feeds`, on each chain it lists.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Api<P extends string> {
  /**
   * Starts a new round at `answer`, updated now (or `age` ago), without a transaction; `emit` sends `setAnswer`
   * instead, for tests that watch `AnswerUpdated` (that mines a block).
   */
  readonly setPrice: (
    pair: P,
    answer: bigint,
    options?: { readonly age?: Duration.Input | undefined; readonly emit?: boolean | undefined }
  ) => Promise<void>
  /** Marks the feed updated now (chain time). */
  readonly touch: (pair: P) => Promise<void>
  /** Marks the feed last updated `age` ago. */
  readonly stale: (pair: P, age: Duration.Input) => Promise<void>
  /** Makes `latestRoundData` revert with `FeedPaused` until `resume`. */
  readonly pause: (pair: P) => Promise<void>
  readonly resume: (pair: P) => Promise<void>
  /** The feed's current round. */
  readonly read: (pair: P) => Promise<Round>
}

/**
 * The helper of a declared sequencer feed.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SequencerApi {
  /** Sets the sequencer up or down, since `since` (chain time, now by default). */
  readonly setSequencer: (
    status: "up" | "down",
    options?: { readonly since?: bigint | undefined }
  ) => Promise<void>
}

const helperNames = ["setPrice", "touch", "stale", "pause", "resume", "read", "setSequencer", "sequencer"]

const Options = Schema.Struct({
  feeds: Schema.Record(
    Schema.String,
    Schema.Struct({
      decimals: Schema.Number,
      answer: Schema.BigInt,
      description: Schema.optionalKey(Schema.String),
      address: Schema.optionalKey(Schema.String)
    })
  ),
  sequencer: Schema.optionalKey(Schema.Struct({
    address: Schema.optionalKey(Schema.String),
    status: Schema.optionalKey(Schema.Literals(["up", "down"]))
  }))
})

type Context = SetupContext<unknown>

const rpc = <A>(ctx: Context, method: string, params: ReadonlyArray<unknown>) =>
  use(ctx.client, (client) => client.request({ method: method as never, params: params as never }) as Promise<A>)

const word = (value: bigint) => int256Word(value)

// A feed at a fixed address: the mock's code written there, then its storage, as its constructor would set it.
const overlay = Effect.fnUntraced(function*(
  ctx: Context,
  label: string,
  address: Address,
  feed: { readonly decimals: number; readonly answer: bigint; readonly description: string }
) {
  const block = yield* use(ctx.client, (client) => getBlock(client))
  yield* rpc(ctx, "anvil_setCode", [address, mockAggregator.runtime])
  for (
    const [slot, value] of [
      [slots.answer, word(feed.answer)],
      [slots.updatedAt, word(block.timestamp)],
      [slots.startedAt, word(block.timestamp)],
      [slots.round, word(packRound({ roundId: BigInt(1), decimals: feed.decimals, paused: false }))],
      [slots.description, shortString(feed.description)]
    ] as const
  ) {
    yield* rpc(ctx, "anvil_setStorageAt", [address, slot, value])
  }
  return yield* ctx.at({ label, abi: mockAggregatorAbi, address })
})

const place = (
  ctx: Context,
  label: string,
  feed: { readonly decimals: number; readonly answer: bigint; readonly description: string; readonly address?: string }
) =>
  feed.address === undefined
    ? ctx.deploy({
      label,
      abi: mockAggregatorAbi,
      bytecode: mockAggregator.bytecode,
      args: [feed.decimals, feed.description, feed.answer]
    })
    : overlay(ctx, label, feed.address as Address, feed)

const makeApi = (client: Client, data: Record<string, { readonly address: Address }>): Api<string> & SequencerApi => {
  const addressOf = (pair: string) => {
    const feed = data[pair]
    if (feed === undefined) throw new Error(`devnet: feeds has no feed "${pair}"`)
    return feed.address
  }
  const now = async () => (await getBlock(client)).timestamp
  const seconds = (age: Duration.Input) => BigInt(Math.floor(Duration.toSeconds(Duration.fromInputUnsafe(age))))
  const load = async (feed: Address, slot: Hex) =>
    hexToBigInt(await request<Hex>(client, "eth_getStorageAt", [feed, slot, "latest"]))
  const store = (feed: Address, slot: Hex, value: bigint) =>
    request<void>(client, "anvil_setStorageAt", [feed, slot, word(value)])
  const updateRound = async (
    feed: Address,
    f: (round: ReturnType<typeof unpackRound>) => ReturnType<typeof unpackRound>
  ): Promise<void> => store(feed, slots.round, packRound(f(unpackRound(await load(feed, slots.round)))))
  const setTimes = async (feed: Address, at: bigint) => {
    await store(feed, slots.updatedAt, at)
    await store(feed, slots.startedAt, at)
  }
  const newRound = async (feed: Address, answer: bigint, at: bigint) => {
    await store(feed, slots.answer, answer)
    await setTimes(feed, at)
    await updateRound(feed, (round) => ({ ...round, roundId: round.roundId + BigInt(1) }))
  }
  const onFeed = <A>(pair: string, f: (feed: Address) => Promise<A>) =>
    serial(client, addressOf(pair), () => f(addressOf(pair)))

  return {
    setPrice: (pair, answer, options) =>
      onFeed(pair, async (feed) => {
        const at = (await now()) - (options?.age === undefined ? BigInt(0) : seconds(options.age))
        if (options?.emit !== true) return newRound(feed, answer, at)
        await send(client, {
          to: feed,
          data: encodeFunctionData({ abi: mockAggregatorAbi, functionName: "setAnswer", args: [answer, at] })
        })
      }),
    touch: (pair) => onFeed(pair, async (feed) => setTimes(feed, await now())),
    stale: (pair, age) => onFeed(pair, async (feed) => setTimes(feed, (await now()) - seconds(age))),
    pause: (pair) => onFeed(pair, (feed) => updateRound(feed, (round) => ({ ...round, paused: true }))),
    resume: (pair) => onFeed(pair, (feed) => updateRound(feed, (round) => ({ ...round, paused: false }))),
    read: async (pair) => {
      const [roundId, answer, startedAt, updatedAt] = await readContract(client, {
        address: addressOf(pair),
        abi: mockAggregatorAbi,
        functionName: "latestRoundData"
      })
      return { roundId, answer, startedAt, updatedAt }
    },
    setSequencer: (status, options) =>
      onFeed(
        "sequencer",
        async (feed) => newRound(feed, status === "up" ? BigInt(0) : BigInt(1), options?.since ?? (await now()))
      )
  }
}

const factory = SetupModule.define()({
  name: "feeds",
  identifier: "devnet/feeds",
  version: "0.0.1",
  options: Options,
  setup: (ctx, options) =>
    Effect.gen(function*() {
      const data: Record<string, ContractRef.ContractRef> = {}
      for (const [pair, feed] of Object.entries(options.feeds)) {
        data[pair] = yield* place(ctx as Context, pair, { ...feed, description: feed.description ?? pair })
      }
      if (options.sequencer !== undefined) {
        data.sequencer = yield* place(ctx as Context, "sequencer", {
          decimals: 0,
          answer: options.sequencer.status === "down" ? BigInt(1) : BigInt(0),
          description: "L2 Sequencer Uptime Status Feed".slice(0, 31),
          ...(options.sequencer.address === undefined ? {} : { address: options.sequencer.address })
        })
      }
      return data
    }) as Effect.Effect<Record<string, ContractRef.ContractRef>, DevnetError.DevnetError>,
  expose: (ctx, data) => makeApi(ctx.client, data as Record<string, { readonly address: Address }>)
})

/**
 * Deploys Chainlink-compatible feeds on the chains it lists; each feed is under its pair key
 * (`devnet.op.feeds["ETH/USD"]`, and in `contracts`), with helpers that set prices and freshness without
 * transactions.
 *
 * **Details**
 *
 * `latestRoundData` returns `(roundId, answer, startedAt, updatedAt, roundId)`; `getRoundData` answers the current
 * round and reverts `NoDataPresent` for any other; `version()` is 4. Each `setPrice` starts a new round. With
 * `sequencer`, an uptime feed for L2 protocols is added, set with `setSequencer`.
 *
 * **Gotchas**
 *
 * Feeds are updated at the setup's chain time: a test that advances the clock sees them go stale, as on mainnet; call
 * `touch` to make one fresh. Keys cannot be helper names (`setPrice`, `touch`, …, `sequencer`).
 *
 * **Example** (An ETH/USD feed)
 *
 * ```ts
 * import { createDevnet, defineDevnet, ethereum } from "devnet"
 * import { feeds } from "devnet/modules/feeds"
 *
 * const Local = defineDevnet({
 *   chains: { l1: ethereum() },
 *   modules: [feeds({ chains: ["l1"], feeds: { "ETH/USD": { decimals: 8, answer: 3000_00000000n } } })]
 * })
 * await using devnet = await createDevnet(Local)
 * await devnet.l1.feeds.setPrice("ETH/USD", 2500_00000000n)
 * await devnet.l1.feeds.stale("ETH/USD", "2 hours")
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const feeds: {
  <
    const Chains extends string,
    const F extends Readonly<Record<string, FeedSpec>>,
    const S extends SequencerSpec | undefined = undefined
  >(options: {
    readonly chains: ReadonlyArray<Chains>
    readonly feeds: F
    readonly sequencer?: S
  }): SetupModule.SetupModule<
    "feeds",
    Data<F, S>,
    Api<keyof F & string> & ([S] extends [undefined] ? {} : SequencerApi),
    never,
    Chains
  >
  readonly ref: SetupModule.Ref<"feeds", Data<Readonly<Record<string, FeedSpec>>, undefined>, Api<string>>
} = Object.assign(
  (options: { readonly chains: ReadonlyArray<string>; readonly feeds: Readonly<Record<string, FeedSpec>> }) => {
    const clash = Object.keys(options.feeds).find((key) => helperNames.includes(key))
    if (clash !== undefined) throw new Error(`devnet: feeds cannot have a feed named "${clash}": it is a helper`)
    return factory(options as never)
  },
  { ref: factory.ref }
) as never
