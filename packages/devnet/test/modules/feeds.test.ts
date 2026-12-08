import { assert, describe, it, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { type Hex, hexToBigInt, parseEventLogs } from "viem"

import * as Chain from "devnet/effect/Chain"
import * as ChainClock from "devnet/effect/ChainClock"
import * as Devnet from "devnet/effect/Devnet"
import type * as DevnetError from "devnet/effect/DevnetError"
import * as SetupModule from "devnet/effect/SetupModule"
import { feeds, mockAggregatorAbi } from "devnet/modules/feeds"
import { packRound, shortString, slots, unpackRound } from "devnet/modules/internal/feeds/layout"

import { anvilServices } from "../anvil.test-utils.ts"

// A real feed's address on mainnet (ETH/USD), holding other code before `feeds` overlays it.
const realFeed = "0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419"
const occupant = SetupModule.make({
  name: "occupant",
  chains: ["l1"],
  setup: (ctx) => Effect.as(ctx.etch({ label: "occupant", abi: [], address: realFeed, code: "0x60006000fd" }), {})
})

class Local extends Devnet.make("feeds").add({ l1: Chain.ethereum() }).enable(
  occupant,
  feeds({
    chains: ["l1"],
    feeds: {
      "ETH/USD": { decimals: 8, answer: BigInt(3000_00000000) },
      "BTC/USD": { decimals: 8, answer: BigInt(60000_00000000), address: realFeed, description: "BTC / USD" }
    },
    sequencer: { status: "up" }
  })
) {}

const l1Handle = Effect.service(Devnet.chain(Local, "l1"))
const onL1 = <A, E, R>(body: (l1: Effect.Success<typeof l1Handle>) => Effect.Effect<A, E, R>) =>
  Effect.scoped(Effect.gen(function*() {
    const l1 = yield* l1Handle
    yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
    return yield* body(l1)
  }))

const storage = (chain: Chain.Handle, address: Hex, slot: Hex) =>
  chain.use((client) => client.getStorageAt({ address, slot })) as Effect.Effect<Hex, DevnetError.DevnetError>
const latest = (chain: Chain.Handle) => Effect.map(chain.use((client) => client.getBlock()), (block) => block)

describe("feeds", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("stores its fields where the layout says, as setAnswer writes them", () =>
        onL1((l1) =>
          Effect.gen(function*() {
            const feed = l1.feeds["ETH/USD"]
            yield* l1.feeds.setPrice("ETH/USD", BigInt(-5), { emit: true })
            const round = yield* l1.use(() => feed.read.latestRoundData())
            const word = (slot: Hex) => Effect.map(storage(l1, feed.address, slot), hexToBigInt)

            assert.strictEqual(yield* word(slots.answer), (BigInt(1) << BigInt(256)) - BigInt(5))
            assert.strictEqual(yield* word(slots.updatedAt), round[3])
            assert.strictEqual(yield* word(slots.startedAt), round[2])
            assert.deepStrictEqual(unpackRound(yield* word(slots.round)), {
              roundId: BigInt(2),
              decimals: 8,
              paused: false
            })
            assert.strictEqual(yield* storage(l1, feed.address, slots.description), shortString("ETH/USD"))
            assert.strictEqual(round[1], BigInt(-5))
          })
        ))

      it.effect("sets a price at chain time without mining a block", () =>
        onL1((l1) =>
          Effect.gen(function*() {
            const before = yield* latest(l1)
            yield* l1.feeds.setPrice("ETH/USD", BigInt(2500_00000000))
            const round = yield* l1.feeds.read("ETH/USD")

            assert.strictEqual(round.answer, BigInt(2500_00000000))
            assert.strictEqual(round.updatedAt, before.timestamp)
            assert.strictEqual(round.roundId, BigInt(2))
            assert.strictEqual((yield* latest(l1)).number, before.number)
          })
        ))

      it.effect("ages and refreshes a feed on chain time", () =>
        onL1((l1) =>
          Effect.gen(function*() {
            const start = (yield* latest(l1)).timestamp
            yield* l1.feeds.setPrice("ETH/USD", BigInt(1), { age: "10 minutes" })
            assert.strictEqual((yield* l1.feeds.read("ETH/USD")).updatedAt, start - BigInt(600))

            yield* l1.feeds.stale("ETH/USD", "2 hours")
            assert.strictEqual((yield* l1.feeds.read("ETH/USD")).updatedAt, start - BigInt(7200))

            const advanced = yield* ChainClock.advance(Local, "1 hour")
            yield* l1.feeds.touch("ETH/USD")
            assert.strictEqual((yield* l1.feeds.read("ETH/USD")).updatedAt, advanced)
          })
        ))

      it.effect("pauses a feed until resumed, and refuses unknown rounds", () =>
        onL1((l1) =>
          Effect.gen(function*() {
            yield* l1.feeds.pause("ETH/USD")
            const paused = yield* Effect.flip(l1.feeds.read("ETH/USD"))
            const unknown = yield* Effect.flip(l1.use(() => l1.feeds["ETH/USD"].read.getRoundData([BigInt(9)])))
            yield* l1.feeds.resume("ETH/USD")

            assert.strictEqual(paused.reason._tag, "ContractReverted")
            assert.strictEqual((paused.reason as { readonly errorName?: string }).errorName, "FeedPaused")
            assert.strictEqual((unknown.reason as { readonly errorName?: string }).errorName, "NoDataPresent")
            assert.strictEqual((yield* l1.feeds.read("ETH/USD")).answer, BigInt(3000_00000000))
          })
        ))

      it.effect("emits Chainlink's events when asked", () =>
        onL1((l1) =>
          Effect.gen(function*() {
            yield* l1.feeds.setPrice("ETH/USD", BigInt(7), { emit: true })
            const logs = yield* l1.use((client) => client.getLogs({ address: l1.feeds["ETH/USD"].address }))
            const events = parseEventLogs({ abi: mockAggregatorAbi, logs }).map((log) => log.eventName)

            assert.deepStrictEqual(events, ["NewRound", "AnswerUpdated"])
          })
        ))

      it.effect("stands in for a real feed at its address", () =>
        onL1((l1) =>
          Effect.gen(function*() {
            const round = yield* l1.feeds.read("BTC/USD")

            assert.strictEqual(l1.feeds["BTC/USD"].address, realFeed)
            assert.strictEqual(round.answer, BigInt(60000_00000000))
            assert.strictEqual(yield* l1.use(() => l1.feeds["BTC/USD"].read.description()), "BTC / USD")
            assert.strictEqual(yield* l1.use(() => l1.feeds["BTC/USD"].read.decimals()), 8)
          })
        ))

      it.effect("reports the sequencer up or down", () =>
        onL1((l1) =>
          Effect.gen(function*() {
            assert.strictEqual(yield* l1.use(() => l1.feeds.sequencer.read.latestAnswer()), BigInt(0))
            yield* l1.feeds.setSequencer("down", { since: BigInt(5) })
            const [, answer, startedAt] = yield* l1.use(() => l1.feeds.sequencer.read.latestRoundData())

            assert.deepStrictEqual([answer, startedAt], [BigInt(1), BigInt(5)])
          })
        ))

      it.effect("keeps every feed under its pair in the chain's contracts", () =>
        Effect.gen(function*() {
          const l1 = yield* l1Handle
          assert.deepStrictEqual(Object.keys(l1.contracts).sort(), ["BTC/USD", "ETH/USD", "sequencer"])
        }))
    }
  )

  it("packs and unpacks the round slot", () => {
    const round = { roundId: BigInt(42), decimals: 18, paused: true }
    assert.deepStrictEqual(unpackRound(packRound(round)), round)
  })

  it("refuses a description longer than a short string", () => {
    assert.throws(() => shortString("x".repeat(32)), /at most 31 bytes/)
  })
})
