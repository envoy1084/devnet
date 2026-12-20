import { assert, describe, it, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as ChainClock from "devnet/effect/ChainClock"
import * as Devnet from "devnet/effect/Devnet"
import * as Snapshot from "devnet/effect/Snapshot"
import * as Clock from "effect/Clock"
import * as DateTime from "effect/DateTime"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import { anvilServices } from "../anvil.test-utils.ts"

// The genesis timestamp devnet pins for an empty source: 2026-01-01T00:00:00Z.
const genesis = BigInt(1_767_225_600)

class Local extends Devnet.make("clock").add({ l1: Chain.ethereum(), l2: Chain.ethereum({ timestampInterval: 2 }) }) {}

const latest = (chain: Chain.Handle) => chain.use((client) => client.getBlock())

class Now extends Devnet.make("clock-now", { genesisTimestamp: "now" }).add({
  l1: Chain.ethereum(),
  op: Chain.opStack({ parent: "l1" })
}) {}

describe("ChainClock", () => {
  it.live("genesisTimestamp: \"now\" starts every chain at the wall clock of the start", () =>
    Effect.gen(function*() {
      const before = BigInt(Math.floor((yield* Clock.currentTimeMillis) / 1000))
      const starts = yield* Effect.gen(function*() {
        const chains = yield* Effect.all([Devnet.chain(Now, "l1"), Devnet.chain(Now, "op")])
        return yield* Effect.forEach(chains, (chain) =>
          Effect.map(
            chain.use((client) => client.getBlock({ blockNumber: BigInt(0) })),
            (block) => block.timestamp
          ))
      }).pipe(Effect.provide(Layer.provideMerge(Devnet.layer(Now), anvilServices)))
      const after = BigInt(Math.floor((yield* Clock.currentTimeMillis) / 1000))

      assert.strictEqual(starts[1], starts[0])
      assert.isTrue(before <= starts[0]! && starts[0]! <= after)
    }))

  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("time starts at the pinned genesis and moves by the interval per block, not with the wall clock", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const start = yield* l1.use((client) => client.getBlock({ blockNumber: BigInt(0) }))
          yield* Effect.forEach(
            l1.accounts.slice(0, 10),
            (account) => l1.send({ account, to: "0x000000000000000000000000000000000000dEaD", value: BigInt(1) }),
            { concurrency: "unbounded", discard: true }
          )
          const head = yield* latest(l1)

          assert.strictEqual(start.timestamp, genesis)
          assert.strictEqual(head.timestamp, genesis + head.number * BigInt(12))
        }).pipe(Snapshot.isolated(Local)))

      it.effect("advance moves every chain to one timestamp", () =>
        Effect.gen(function*() {
          const [l1, l2] = yield* Effect.all([Devnet.chain(Local, "l1"), Devnet.chain(Local, "l2")])
          yield* l2.mine({ blocks: 7 })
          const before = yield* Effect.all([latest(l1), latest(l2)])
          const target = yield* ChainClock.advance(Local, "1 day")
          const after = yield* Effect.all([latest(l1), latest(l2)])
          const max = before[0].timestamp > before[1].timestamp ? before[0].timestamp : before[1].timestamp

          assert.strictEqual(target, max + BigInt(86_400))
          assert.deepStrictEqual(after.map((block) => block.timestamp), [target, target])
          assert.strictEqual(yield* ChainClock.now(Local, { chain: "l2" }), target)
        }).pipe(Snapshot.isolated(Local)))

      it.effect("mine spaces blocks by interval on every chain, then the declared interval applies again", () =>
        Effect.gen(function*() {
          const [l1, l2] = yield* Effect.all([Devnet.chain(Local, "l1"), Devnet.chain(Local, "l2")])
          const moved = Effect.fnUntraced(function*(chain: Chain.Handle, mine: Effect.Effect<void, unknown>) {
            const before = yield* latest(chain)
            yield* mine
            return (yield* latest(chain)).timestamp - before.timestamp
          })

          assert.strictEqual(yield* moved(l1, l1.mine({ blocks: 2, interval: 120 })), BigInt(240))
          assert.strictEqual(yield* moved(l2, l2.mine({ blocks: 2, interval: 120 })), BigInt(240))
          assert.strictEqual(yield* moved(l1, l1.mine()), BigInt(12))
          assert.strictEqual(yield* moved(l2, l2.mine({ blocks: 2 })), BigInt(4))
        }).pipe(Snapshot.isolated(Local)))

      it.effect("advance and warp with chain, or on a chain's clock, move that chain only", () =>
        Effect.gen(function*() {
          const [l1, l2] = yield* Effect.all([Devnet.chain(Local, "l1"), Devnet.chain(Local, "l2")])
          const start = yield* Effect.all([latest(l1), latest(l2)])
          const ahead = yield* ChainClock.advance(Local, "1 hour", { chain: "l2" })
          const unmoved = yield* latest(l1)
          yield* l1.clock.warp(ahead + BigInt(60))
          const later = yield* l2.clock.advance("1 minute")

          assert.strictEqual(ahead, start[1].timestamp + BigInt(3600))
          assert.strictEqual(unmoved.timestamp, start[0].timestamp)
          assert.strictEqual(yield* l1.clock.now(), ahead + BigInt(60))
          assert.strictEqual(later, ahead + BigInt(60))
          assert.strictEqual(yield* ChainClock.now(Local, { chain: "l2" }), later)
        }).pipe(Snapshot.isolated(Local)))

      it.effect("applies both concurrent advances to every chain", () =>
        Effect.gen(function*() {
          const start = yield* ChainClock.now(Local)
          const minute = ChainClock.advance(Local, "1 minute")
          const targets = yield* Effect.all([minute, minute], { concurrency: "unbounded" })
          const end = start + BigInt(120)

          assert.sameMembers(targets, [start + BigInt(60), end])
          assert.strictEqual(yield* ChainClock.now(Local, { chain: "l1" }), end)
          assert.strictEqual(yield* ChainClock.now(Local, { chain: "l2" }), end)
        }).pipe(Snapshot.isolated(Local)))

      it.effect("going back fails, so does a fraction of a second, and mine: false only sets the next block", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const now = yield* ChainClock.now(Local)
          const backwards = yield* Effect.flip(ChainClock.warp(Local, now))
          const fraction = yield* Effect.flip(ChainClock.advance(Local, "1500 millis"))
          yield* ChainClock.warp(Local, now + BigInt(1000), { mine: false })
          const unmined = yield* latest(l1)
          yield* l1.mine()

          assert.strictEqual(backwards.reason._tag, "ClockBackwards")
          assert.strictEqual(fraction.reason._tag, "InvalidConfig")
          assert.strictEqual(unmined.timestamp, now)
          assert.strictEqual((yield* latest(l1)).timestamp, now + BigInt(1000))
        }).pipe(Snapshot.isolated(Local)))

      it.effect("refuses a bare number and accepts every unambiguous span", () =>
        Effect.gen(function*() {
          const start = yield* ChainClock.now(Local)
          // What a JavaScript caller (no type check) can pass: Effect would read it as milliseconds.
          const bare = yield* Effect.flip(ChainClock.advance(Local, 60 as never))
          yield* ChainClock.advance(Local, { minutes: 1 })
          yield* ChainClock.advance(Local, Duration.seconds(30))
          yield* ChainClock.advance(Local, [30, 0])

          assert.strictEqual(bare.reason._tag, "InvalidConfig")
          assert.include(bare.message, `write "60 seconds"`)
          assert.strictEqual(yield* ChainClock.now(Local), start + BigInt(120))
        }).pipe(Snapshot.isolated(Local)))

      it.effect("reset takes time back to the baseline", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const baseline = yield* latest(l1)
          yield* ChainClock.advance(Local, "1 day")
          yield* Snapshot.reset(Local)
          yield* l1.mine()

          assert.strictEqual((yield* latest(l1)).timestamp, baseline.timestamp + BigInt(12))
          yield* Snapshot.reset(Local)
        }))

      it.effect("layerFollowChain gives Effect code the chain's time, with real sleeps", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const head = yield* latest(l1)
          const [before, later, unsafe] = yield* Effect.gen(function*() {
            const before = yield* DateTime.now
            yield* ChainClock.advance(Local, "2 hours")
            const later = yield* DateTime.now
            yield* Effect.sleep("10 millis")
            const clock = yield* Clock.Clock
            return [before, later, clock.currentTimeMillisUnsafe()] as const
          }).pipe(Effect.provide(ChainClock.layerFollowChain(Local)))

          assert.strictEqual(DateTime.toEpochMillis(before), Number(head.timestamp) * 1000)
          assert.strictEqual(DateTime.toEpochMillis(later) - DateTime.toEpochMillis(before), 7_200_000)
          assert.strictEqual(unsafe, DateTime.toEpochMillis(later))
        }).pipe(Snapshot.isolated(Local)))
    }
  )
})
