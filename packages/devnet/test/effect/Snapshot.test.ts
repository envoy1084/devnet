import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as DevnetError from "devnet/effect/DevnetError"
import * as Isolation from "devnet/effect/Isolation"
import * as Module from "devnet/effect/Module"
import * as Snapshot from "devnet/effect/Snapshot"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { parseEther } from "viem"

import { anvilServices } from "../anvil.test-utils.ts"

const seeded = "0x000000000000000000000000000000000000c0de"
const keyless = "0x000000000000000000000000000000000000dEaD"

// Puts code on l1 before the baseline, so the baseline is not an empty chain.
const seed = Module.define()({
  name: "seed",
  start: (context) =>
    context.chain("l1").use((client) => client.setCode({ address: seeded, bytecode: "0x60016001" })).pipe(Effect.as({}))
})

class Local extends Devnet.make("isolation").add({ l1: Chain.ethereum(), l2: Chain.ethereum() }).enable(
  seed({ chains: ["l1"] })
) {}

const chains = Effect.all([Devnet.chain(Local, "l1"), Devnet.chain(Local, "l2")])
const stateOf = (chain: Chain.Handle) =>
  chain.use(async (client) => {
    const block = await client.getBlock()
    return {
      number: block.number,
      timestamp: block.timestamp,
      balance: await client.getBalance({ address: keyless }),
      code: await client.getCode({ address: seeded })
    }
  })

describe("Snapshot", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("reset brings every chain back to the baseline", () =>
        Effect.gen(function*() {
          const [l1, l2] = yield* chains
          const before = yield* Effect.all([stateOf(l1), stateOf(l2)])
          yield* Effect.forEach([l1, l2], (chain) =>
            Effect.andThen(chain.setBalance({ address: keyless, value: parseEther("3") }), chain.mine({ blocks: 4 })))
          yield* l1.use((client) =>
            client.setCode({ address: seeded, bytecode: "0x" })
          )
          yield* Snapshot.reset(Local)
          const after = yield* Effect.all([stateOf(l1), stateOf(l2)])

          assert.deepStrictEqual(after, before)
          assert.strictEqual(before[0].code, "0x60016001")
        }))

      it.effect("participants snapshot chains first and revert them last", () =>
        Effect.gen(function*() {
          const calls: Array<string> = []
          const registry = yield* Isolation.registry(Local)
          yield* registry.register({
            identifier: "custom/recorder",
            kind: "custom",
            chains: [],
            quiesce: Effect.acquireRelease(
              Effect.sync(() => void calls.push("pause")),
              () => Effect.sync(() => void calls.push("resume"))
            ),
            snapshot: Effect.sync(() => calls.push("custom snapshot")),
            revert: () => Effect.sync(() => void calls.push("custom revert"))
          })
          const snapshot = yield* Snapshot.take(Local)
          yield* Snapshot.revert(Local, snapshot)

          assert.deepStrictEqual(snapshot.participants, ["chain/l1", "chain/l2", "custom/recorder"])
          assert.deepStrictEqual(calls, ["pause", "custom snapshot", "resume", "pause", "custom revert", "resume"])
        }).pipe(Effect.scoped))

      it.effect("resumes participants when a later one fails to pause", () =>
        Effect.gen(function*() {
          const registry = yield* Isolation.registry(Local)
          const snapshot = yield* Snapshot.take(Local)
          let paused = false
          yield* registry.register({
            identifier: "custom/first",
            kind: "custom",
            chains: [],
            snapshot: Effect.void,
            revert: () => Effect.void,
            quiesce: Effect.acquireRelease(
              Effect.sync(() => {
                paused = true
              }),
              () =>
                Effect.sync(() => {
                  paused = false
                })
            )
          })
          yield* registry.register({
            identifier: "custom/busy",
            kind: "custom",
            chains: [],
            snapshot: Effect.void,
            revert: () => Effect.void,
            quiesce: Effect.fail(
              new DevnetError.DevnetError({
                module: "Snapshot",
                method: "revert",
                reason: new DevnetError.IsolationFailed({ participant: "custom/busy", operation: "Quiesce" })
              })
            )
          })

          const error = yield* Effect.flip(Snapshot.revert(Local, snapshot))

          assert.strictEqual(error.reason._tag, "IsolationFailed")
          assert.isFalse(paused)
        }).pipe(Effect.scoped))

      it.effect("isolated reverts after the inner effect fails", () =>
        Effect.gen(function*() {
          const [l1] = yield* chains
          const failure = yield* Effect.flip(
            Effect.andThen(l1.setBalance({ address: keyless, value: BigInt(9) }), Effect.fail("inner failure")).pipe(
              Snapshot.isolated(Local)
            )
          )

          assert.strictEqual(failure, "inner failure")
          assert.strictEqual(yield* l1.use((client) => client.getBalance({ address: keyless })), BigInt(0))
        }))

      it.effect("a chain snapshot reverts that chain only", () =>
        Effect.gen(function*() {
          const [l1, l2] = yield* chains
          const snapshot = yield* l1.snapshot
          yield* l1.mine({ blocks: 2 })
          yield* l2.mine({ blocks: 2 })
          const l2Head = yield* l2.use((client) => client.getBlockNumber())
          yield* l1.revert(snapshot)

          assert.deepStrictEqual(snapshot.participants, ["chain/l1"])
          assert.strictEqual(yield* l2.use((client) => client.getBlockNumber()), l2Head)
          yield* Snapshot.reset(Local)
        }))

      it.effect("a write left in flight fails the revert instead of landing on the next test", () =>
        Effect.gen(function*() {
          const [l1] = yield* chains
          yield* l1.use((client) => client.setAutomine(false))
          // A node-signed sync send waits for a block that never comes until the test mines one.
          void l1.client.devnet.sendTransactionSync({ from: l1.accounts[0]!.address, to: keyless, value: BigInt(1) })
            .catch(() => undefined)
          const error = yield* Effect.flip(Snapshot.reset(Local)).pipe(
            Effect.provideService(Snapshot.QuiesceTimeout, "200 millis")
          )
          yield* l1.mine()
          yield* Snapshot.reset(Local)

          assert.strictEqual(error.reason._tag, "IsolationFailed")
          assert.include(error.message, "eth_sendTransactionSync")
        }))

      it.effect("a chain reset behind devnet's back is reloaded from the baseline", () =>
        Effect.gen(function*() {
          const [l1] = yield* chains
          const baseline = yield* stateOf(l1)
          const old = yield* Snapshot.take(Local)
          const { reloads } = yield* Snapshot.stats(Local)
          yield* l1.mine({ blocks: 2 })
          yield* l1.use((client) =>
            client.request({ method: "anvil_reset" as never, params: [] as never }) as Promise<unknown>
          )
          yield* Snapshot.reset(Local)
          const after = yield* stateOf(l1)
          const stale = yield* Effect.flip(Snapshot.revert(Local, old))

          assert.deepStrictEqual(after, baseline)
          assert.strictEqual((yield* Snapshot.stats(Local)).reloads, reloads + 1)
          assert.strictEqual(stale.reason._tag, "SnapshotNotFound")
        }))

      it.effect("the per-test cycle keeps one snapshot outstanding", () =>
        Effect.gen(function*() {
          const [l1] = yield* chains
          for (let cycle = 0; cycle < 10; cycle++) {
            yield* l1.send({ to: keyless, value: BigInt(1) })
            yield* Snapshot.reset(Local)
          }
          const stats = yield* Snapshot.stats(Local)

          assert.strictEqual(stats.outstanding, 1)
          assert.deepStrictEqual(stats.dirty, [])
        }))

      it.effect("a restart drops every snapshot and takes a new baseline", () =>
        Effect.gen(function*() {
          const [l1] = yield* chains
          const old = yield* Snapshot.take(Local)
          yield* l1.restart
          const stale = yield* Effect.flip(Snapshot.revert(Local, old))

          assert.strictEqual(stale.reason._tag, "SnapshotNotFound")
        }))
    }
  )
})
