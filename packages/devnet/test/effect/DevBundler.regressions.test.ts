import { assert, describe, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type { Address, Hex } from "viem"
import { formatUserOperationRequest } from "viem/account-abstraction"

import * as Chain from "devnet/effect/Chain"
import * as ChainClock from "devnet/effect/ChainClock"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import { executorKeys } from "devnet/effect/internal/bundler/executors"
import * as Isolation from "devnet/effect/Isolation"
import * as Snapshot from "devnet/effect/Snapshot"

import { anvilServices } from "../anvil.test-utils.ts"
import {
  aaContracts,
  deployTestAccount,
  entryPointAddress,
  testAccountCalls,
  testAccountOperation
} from "./bundler/bundler.test-utils.ts"

// The flake classes a bundler outside the devnet's snapshots produces (Alto's E1–E4), each as a test that must pass.
class Local extends Devnet.make("bundler-regressions").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

interface Receipt {
  readonly userOpHash: Hex
  readonly success: boolean
  readonly receipt: { readonly transactionHash: Hex; readonly blockNumber: Hex }
}

// A bundler registered with the devnet's isolation, between a snapshot and a revert of the chain.
const withBundler = <A, E, R>(body: (bundler: DevBundler.Service, l1: Chain.Handle) => Effect.Effect<A, E, R>) =>
  Effect.scoped(Effect.gen(function*() {
    const l1 = yield* Devnet.chain(Local, "l1")
    yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
    const bundler = yield* DevBundler.make({ rpc: l1, http: false })
    yield* (yield* Isolation.registry(Local)).register(bundler.participant)
    return yield* body(bundler, l1)
  }))

const send = (bundler: DevBundler.Service, account: Address, nonce: bigint) =>
  Effect.flatMap(
    bundler.request({
      method: "eth_sendUserOperation",
      params: [
        formatUserOperationRequest(testAccountOperation(account, testAccountCalls.emitMarker(nonce), { nonce })),
        entryPointAddress("0.7")
      ]
    }),
    (hash) => bundler.request({ method: "eth_getUserOperationReceipt", params: [hash] })
  ) as Effect.Effect<Receipt, never>

describe("DevBundler regressions", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("E1: the same sender's op succeeds again after a revert", () =>
        withBundler((bundler, l1) =>
          Effect.gen(function*() {
            const account = yield* l1.use((client) => deployTestAccount(client))
            const snapshot = yield* Snapshot.take(Local)
            const first = yield* send(bundler, account, BigInt(0))
            yield* Snapshot.revert(Local, snapshot)
            const again = yield* send(bundler, account, BigInt(0))

            assert.isTrue(first.success)
            assert.isTrue(again.success)
          })
        ))

      it.effect("E2: ops after a revert land without a hang, in their own blocks at the re-mined height", () =>
        withBundler((bundler, l1) =>
          Effect.gen(function*() {
            const account = yield* l1.use((client) => deployTestAccount(client))
            const snapshot = yield* Snapshot.take(Local)
            const before = yield* send(bundler, account, BigInt(0))
            yield* Snapshot.revert(Local, snapshot)
            const receipts = [yield* send(bundler, account, BigInt(0)), yield* send(bundler, account, BigInt(1))]
            const blocks = receipts.map((receipt) => BigInt(receipt.receipt.blockNumber))

            assert.strictEqual(blocks[0], BigInt(before.receipt.blockNumber))
            assert.strictEqual(blocks[1], blocks[0]! + BigInt(1))
          })
        ))

      it.effect("E3: nothing is resubmitted after a revert", () =>
        withBundler((bundler, l1) =>
          Effect.gen(function*() {
            const account = yield* l1.use((client) => deployTestAccount(client))
            const snapshot = yield* Snapshot.take(Local)
            yield* send(bundler, account, BigInt(0))
            yield* Snapshot.revert(Local, snapshot)
            const start = yield* l1.use((client) => client.getBlockNumber())
            yield* l1.mine({ blocks: 3 })
            const senders = yield* l1.use((client) =>
              Promise.all(
                [1, 2, 3].map((offset) =>
                  client.getBlock({ blockNumber: start + BigInt(offset), includeTransactions: true })
                )
              ).then((blocks) => blocks.flatMap((block) => block.transactions.map((tx) => tx.from.toLowerCase())))
            )
            const executor = executorKeys("0.7", 1)[0]!.address.toLowerCase()

            assert.notInclude(senders, executor)
            assert.deepStrictEqual(yield* bundler.dumpMempool(), [])
          })
        ))

      it.effect("E4: no receipt survives the revert that removed its op", () =>
        withBundler((bundler, l1) =>
          Effect.gen(function*() {
            const account = yield* l1.use((client) => deployTestAccount(client))
            const snapshot = yield* Snapshot.take(Local)
            const sent = yield* send(bundler, account, BigInt(0))
            const byHash = yield* bundler.request({ method: "eth_getUserOperationByHash", params: [sent.userOpHash] })
            yield* Snapshot.revert(Local, snapshot)

            assert.isNotNull(byHash)
            assert.isNull(yield* bundler.request({ method: "eth_getUserOperationReceipt", params: [sent.userOpHash] }))
            assert.isNull(yield* bundler.request({ method: "eth_getUserOperationByHash", params: [sent.userOpHash] }))
          })
        ))

      it.effect("sends an op after the chain warps a day ahead", () =>
        withBundler((bundler, l1) =>
          Effect.gen(function*() {
            const account = yield* l1.use((client) => deployTestAccount(client))
            const now = (yield* l1.use((client) => client.getBlock())).timestamp
            yield* ChainClock.warp(Local, now + BigInt(86_400))

            assert.isTrue((yield* send(bundler, account, BigInt(0))).success)
          })
        ))

      it.effect("stays clean through 50 revert cycles of two ops each", () =>
        withBundler((bundler, l1) =>
          Effect.gen(function*() {
            const account = yield* l1.use((client) => deployTestAccount(client))
            const baseline = (yield* Snapshot.stats(Local)).outstanding
            const snapshot = yield* Snapshot.take(Local)
            for (let cycle = 0; cycle < 50; cycle++) {
              const receipts = [yield* send(bundler, account, BigInt(0)), yield* send(bundler, account, BigInt(1))]
              assert.isTrue(receipts.every((receipt) => receipt.success))
              yield* Snapshot.revert(Local, snapshot)
            }
            const stats = yield* Snapshot.stats(Local)

            assert.strictEqual(stats.outstanding, baseline + 1)
            assert.deepStrictEqual(stats.dirty, [])
            assert.deepStrictEqual(yield* bundler.dumpMempool(), [])
          })
        ))
    }
  )
})
