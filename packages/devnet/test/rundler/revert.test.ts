import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Sidecar from "devnet/effect/Sidecar"
import * as Snapshot from "devnet/effect/Snapshot"
import { aa, rundler } from "devnet/modules/aa"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { execFileSync } from "node:child_process"
import { keccak256, toHex } from "viem"
import { privateKeyToAccount } from "viem/accounts"

import { anvilServices } from "../anvil.test-utils.ts"

const services = Layer.provideMerge(Sidecar.layerProcess, anvilServices)
const recipient = "0x00000000000000000000000000000000000000ab"
const owner = (seed: number) => privateKeyToAccount(`0x${seed.toString(16).padStart(64, "0")}`)
const signer = privateKeyToAccount(keccak256(toHex("devnet/aa/rundler/l1/0.7/signer"))).address

const rundlerPids = () =>
  execFileSync("ps", ["-ax", "-o", "pid=,args="], { encoding: "utf8" })
    .split("\n")
    .filter((line) => /\brundler node\b/.test(line) && line.includes("--node_http"))
    .map((line) => Number(line.trim().split(/\s+/)[0]))

class Reverting extends Devnet.make("rundler-revert").add({ l1: Chain.ethereum() }).enable(
  aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"], bundler: rundler({ onRevert: "restart" }) })
) {}

class Clearing extends Devnet.make("rundler-revert-clear").add({ l1: Chain.ethereum() }).enable(
  aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"], bundler: rundler({ onRevert: "clear" }) })
) {}

const send = Effect.fnUntraced(function*(seed: number) {
  const l1 = yield* Devnet.chain(Reverting, "l1")
  const account = yield* l1.aa.accounts.simple({ owner: owner(seed) })
  return yield* l1.aa.sendUserOperation({ account, calls: [{ to: recipient, value: BigInt(0) }], sponsor: true })
})

const sendClearing = Effect.fnUntraced(function*(seed: number) {
  const l1 = yield* Devnet.chain(Clearing, "l1")
  const account = yield* l1.aa.accounts.simple({ owner: owner(seed) })
  return yield* l1.aa.sendUserOperation({ account, calls: [{ to: recipient, value: BigInt(0) }], sponsor: true })
})

describe("Rundler after a revert (onRevert: restart)", () => {
  layer(Layer.provideMerge(Devnet.layer(Reverting), services), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("E1/E4: the same sender lands again, and the reverted receipt is gone", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Reverting, "l1")
          const snapshot = yield* Snapshot.take(Reverting)
          const first = yield* send(0xf1)
          yield* Snapshot.revert(Reverting, snapshot)
          const stale = yield* l1.use(() =>
            l1.aa.bundler!.client().request({ method: "eth_getUserOperationReceipt", params: [first.hash] })
          )
          const again = yield* send(0xf1)
          yield* Snapshot.revert(Reverting, snapshot)

          assert.isTrue(first.receipt.success)
          assert.isNull(stale)
          assert.isTrue(again.receipt.success)
        }))

      it.effect("E2/E3: two operations land after a revert, and nothing is resubmitted", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Reverting, "l1")
          const snapshot = yield* Snapshot.take(Reverting)
          yield* send(0xf2)
          yield* Snapshot.revert(Reverting, snapshot)
          const results = yield* Effect.forEach([0xf3, 0xf4], send)
          yield* Snapshot.revert(Reverting, snapshot)
          const before = yield* l1.use((client) => client.getTransactionCount({ address: signer }))
          yield* l1.mine({ blocks: 5 })
          const after = yield* l1.use((client) => client.getTransactionCount({ address: signer }))

          assert.isTrue(results.every((result) => result.receipt.success))
          assert.strictEqual(after, before)
        }))

      it.effect("restarts Rundler only after a test used it, and flushes an empty pool at once", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Reverting, "l1")
          // A resync the previous test left due happens here, so this test starts from a settled bundler.
          yield* l1.aa.bundler!.flush
          const snapshot = yield* Snapshot.take(Reverting)
          const initial = rundlerPids()
          yield* Snapshot.revert(Reverting, snapshot)
          const untouched = rundlerPids()
          const started = Date.now()
          yield* l1.aa.bundler!.flush
          const emptyFlush = Date.now() - started
          yield* l1.use(() => l1.aa.bundler!.client().request({ method: "eth_supportedEntryPoints" }))
          yield* Snapshot.revert(Reverting, snapshot)
          const beforeNextUse = rundlerPids()
          // The restart waits for the next use, by which time the chain itself has reverted.
          yield* l1.aa.bundler!.flush
          const touched = rundlerPids()

          assert.deepStrictEqual(untouched, initial)
          assert.deepStrictEqual(beforeNextUse, initial)
          assert.notDeepEqual(touched, initial)
          // An empty pool skips sendBundleNow, which Rundler would retry for about three seconds.
          assert.isBelow(emptyFlush, 1_000)
        }))

      it.effect("restarts an unused Rundler after a revert deeper than its chain history", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Reverting, "l1")
          yield* l1.aa.bundler!.flush
          const snapshot = yield* Snapshot.take(Reverting)
          const initial = rundlerPids()
          // Rundler keeps 16 blocks of history when it restarts on revert.
          yield* l1.mine({ blocks: 17 })
          yield* Snapshot.revert(Reverting, snapshot)
          yield* l1.aa.bundler!.flush

          assert.notDeepEqual(rundlerPids(), initial)
        }))
    }
  )
})

// A test worker reaches the bundler through its URL (and flushes through the main process), never through the main
// process's transport; the slot owner reverts every participant after each test.
describe("Rundler from a test worker, one revert per test", () => {
  layer(Layer.provideMerge(Devnet.layer(Reverting), services), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      const perTest = Layer.effectDiscard(
        Effect.acquireRelease(
          Snapshot.take(Reverting),
          (snapshot) => Effect.orDie(Snapshot.revert(Reverting, snapshot))
        )
      )
      const asWorker = <A, E, R>(self: Effect.Effect<A, E, R>) =>
        Effect.flatMap(
          Devnet.describe(Reverting),
          (manifest) => Effect.provide(self, Devnet.layerAttach(Reverting, structuredClone(manifest)))
        )

      it.layer(perTest, { buildPerTest: true })((it) => {
        for (const seed of [0xd1, 0xd2, 0xd3]) {
          it.effect(`lands the operation of test ${seed - 0xd0}`, () =>
            Effect.gen(function*() {
              const { receipt } = yield* asWorker(send(seed))

              assert.isTrue(receipt.success)
            }))
        }
      })
    }
  )
})

describe("Rundler after a revert (onRevert: clear)", () => {
  layer(Layer.provideMerge(Devnet.layer(Clearing), services), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("lands the same sender again after a revert undid its bundle, without a restart", () =>
        Effect.gen(function*() {
          const snapshot = yield* Snapshot.take(Clearing)
          const initial = rundlerPids()
          const first = yield* sendClearing(0xc1)
          yield* Snapshot.revert(Clearing, snapshot)
          const again = yield* sendClearing(0xc1)
          yield* Snapshot.revert(Clearing, snapshot)

          assert.isTrue(first.receipt.success)
          assert.isTrue(again.receipt.success)
          assert.deepStrictEqual(rundlerPids(), initial)
        }))
    }
  )
})
