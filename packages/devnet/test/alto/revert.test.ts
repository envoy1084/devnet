import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Sidecar from "devnet/effect/Sidecar"
import * as Snapshot from "devnet/effect/Snapshot"
import { aa, alto } from "devnet/modules/aa"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { execFileSync } from "node:child_process"
import { keccak256, toHex } from "viem"
import { privateKeyToAccount } from "viem/accounts"

import { anvilServices } from "../anvil.test-utils.ts"

const services = Layer.provideMerge(Sidecar.layerProcess, anvilServices)
const recipient = "0x00000000000000000000000000000000000000ab"
const owner = (seed: number) => privateKeyToAccount(`0x${seed.toString(16).padStart(64, "0")}`)

// The keys the backend derives for EntryPoint 0.7's Alto on chain "l1".
const executors = [0, 1, 2].map((index) =>
  privateKeyToAccount(keccak256(toHex(`devnet/aa/alto/l1/0.7/executor/${index}`))).address
)

const altoPids = () =>
  execFileSync("ps", ["-ax", "-o", "pid=,args="], { encoding: "utf8" })
    .split("\n")
    .filter((line) => line.includes(process.execPath) && line.includes("esm/cli/alto.js"))
    .map((line) => Number(line.trim().split(/\s+/)[0]))

for (const onRevert of ["reset", "restart"] as const) {
  class Reverting extends Devnet.make(`alto-${onRevert}`).add({ l1: Chain.ethereum() }).enable(
    aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"], bundler: alto({ onRevert }) })
  ) {}

  const send = Effect.fnUntraced(function*(seed: number) {
    const l1 = yield* Devnet.chain(Reverting, "l1")
    const account = yield* l1.aa.accounts.simple({ owner: owner(seed) })
    return yield* l1.aa.sendUserOperation({ account, calls: [{ to: recipient, value: BigInt(0) }], sponsor: true })
  })

  const receiptOf = (hash: `0x${string}`) =>
    Effect.flatMap(
      Devnet.chain(Reverting, "l1"),
      (l1) => l1.use(() => l1.aa.bundler!.client().request({ method: "eth_getUserOperationReceipt", params: [hash] }))
    )

  describe(`Alto after a revert (onRevert: ${onRevert})`, () => {
    layer(Layer.provideMerge(Devnet.layer(Reverting), services), { timeout: "60 seconds", excludeTestServices: true })(
      (it) => {
        it.effect("E1/E4: the same sender lands again, and the reverted receipt is gone", () =>
          Effect.gen(function*() {
            const snapshot = yield* Snapshot.take(Reverting)
            const first = yield* send(0xe1)
            yield* Snapshot.revert(Reverting, snapshot)
            const stale = yield* receiptOf(first.hash)
            const again = yield* send(0xe1)
            yield* Snapshot.revert(Reverting, snapshot)

            assert.isTrue(first.receipt.success)
            assert.isNull(stale)
            assert.isTrue(again.receipt.success)
          }))

        it.effect("E2: two operations land after a revert", () =>
          Effect.gen(function*() {
            const snapshot = yield* Snapshot.take(Reverting)
            yield* send(0xe2)
            yield* Snapshot.revert(Reverting, snapshot)
            const results = yield* Effect.forEach([0xe3, 0xe4], send)
            yield* Snapshot.revert(Reverting, snapshot)

            assert.isTrue(results.every((result) => result.receipt.success))
          }))

        it.effect("E5: keeps bundling after a revert lowers the chain, past as many bundles as it has executors", () =>
          Effect.gen(function*() {
            const snapshot = yield* Snapshot.take(Reverting)
            yield* Effect.forEach([0xe7, 0xe8, 0xe9, 0xea], send)
            yield* Snapshot.revert(Reverting, snapshot)
            // One bundle each, so a fourth needs an executor one of the first three freed.
            const results = yield* Effect.forEach([0xe7, 0xe8, 0xe9, 0xea], send)
            yield* Snapshot.revert(Reverting, snapshot)

            assert.deepStrictEqual(results.map((result) => result.receipt.success), [true, true, true, true])
          }))

        it.effect("E3: nothing is resubmitted after a revert and new blocks", () =>
          Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Reverting, "l1")
            const snapshot = yield* Snapshot.take(Reverting)
            yield* send(0xe5)
            yield* Snapshot.revert(Reverting, snapshot)
            const before = yield* l1.use((client) =>
              Promise.all(executors.map((address) => client.getTransactionCount({ address })))
            )
            yield* l1.mine({ blocks: 5 })
            const after = yield* l1.use((client) =>
              Promise.all(executors.map((address) => client.getTransactionCount({ address })))
            )

            assert.deepStrictEqual(after, before)
          }))

        if (onRevert === "restart") {
          it.effect("restarts Alto only after a test used it", () =>
            Effect.gen(function*() {
              // A resync the previous test left due happens here, so this test starts from a settled bundler.
              yield* Effect.flatMap(Devnet.chain(Reverting, "l1"), (l1) => l1.aa.bundler!.flush)
              const snapshot = yield* Snapshot.take(Reverting)
              const initial = altoPids()
              yield* Snapshot.revert(Reverting, snapshot)
              const untouched = altoPids()
              yield* send(0xe6)
              yield* Snapshot.revert(Reverting, snapshot)
              const beforeNextUse = altoPids()
              // The restart waits for the next use, by which time the chain itself has reverted.
              yield* Effect.flatMap(Devnet.chain(Reverting, "l1"), (l1) => l1.aa.bundler!.flush)
              const touched = altoPids()

              assert.deepStrictEqual(untouched, initial)
              assert.deepStrictEqual(beforeNextUse, initial)
              assert.notDeepEqual(touched, initial)
            }))
        }
      }
    )
  })

  // A test worker reaches the bundler through its URL (and flushes through the main process), never through the
  // main process's transport; the slot owner reverts every participant after each test.
  describe(`Alto from a test worker, one revert per test (onRevert: ${onRevert})`, () => {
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
}
