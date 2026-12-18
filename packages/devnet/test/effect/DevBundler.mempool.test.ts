import { assert, describe, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type { Address, Hex } from "viem"
import { createBundlerClient, formatUserOperationRequest, type UserOperation } from "viem/account-abstraction"

import * as Chain from "devnet/effect/Chain"
import * as ChainClock from "devnet/effect/ChainClock"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import type * as DevnetError from "devnet/effect/DevnetError"

import { anvilServices } from "../anvil.test-utils.ts"
import {
  aaContracts,
  deployTestAccount,
  entryPointAddress,
  testAccountCalls,
  testAccountOperation,
  validity
} from "./bundler/bundler.test-utils.ts"

class Local extends Devnet.make("bundler-mempool").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

const entryPoint = entryPointAddress("0.7")

const send = (bundler: DevBundler.Service, op: UserOperation) =>
  Effect.map(
    bundler.request({ method: "eth_sendUserOperation", params: [formatUserOperationRequest(op), entryPoint] }),
    (hash) => hash as Hex
  )

const withBundler = <A, E, R>(
  options: Omit<DevBundler.Options, "rpc">,
  body: (bundler: DevBundler.Service, l1: Chain.Handle) => Effect.Effect<A, E, R>
) =>
  Effect.scoped(Effect.gen(function*() {
    const l1 = yield* Devnet.chain(Local, "l1")
    yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
    return yield* body(yield* DevBundler.make({ rpc: l1, ...options }), l1)
  }))

const accounts = (l1: Chain.Handle, count: number, validationData?: bigint) =>
  Effect.forEach(Array.from({ length: count }), () => l1.use((client) => deployTestAccount(client, validationData)))

const marker = (account: Address, nonce = BigInt(0), fees?: { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint }) =>
  testAccountOperation(account, testAccountCalls.emitMarker(nonce), { nonce, ...fees })

const codeOf = (error: DevnetError.DevnetError) => (error.reason as { readonly code?: number }).code

const receiptOf = (bundler: DevBundler.Service, hash: Hex) =>
  bundler.request({ method: "eth_getUserOperationReceipt", params: [hash] }) as Effect.Effect<
    { readonly success: boolean; readonly receipt: { readonly transactionHash: Hex } } | null,
    DevnetError.DevnetError
  >

describe("DevBundler mempool", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("queues ops in manual mode and bundles them all at once", () =>
        withBundler({ bundling: "manual" }, (bundler, l1) =>
          Effect.gen(function*() {
            const [a, b] = yield* accounts(l1, 2)
            const hashes = [yield* send(bundler, marker(a!)), yield* send(bundler, marker(b!))]
            const queued = yield* bundler.dumpMempool()
            const queuedReceipt = yield* receiptOf(bundler, hashes[0]!)
            const sent = yield* bundler.request({ method: "debug_bundler_sendBundleNow" })
            const empty = yield* bundler.request({ method: "debug_bundler_sendBundleNow" })
            const receipts = yield* Effect.forEach(hashes, (hash) => receiptOf(bundler, hash))

            assert.deepStrictEqual(queued.map((op) => op.sender), [a, b])
            assert.isNull(queuedReceipt)
            assert.isString(sent)
            assert.strictEqual(empty, "ok")
            assert.strictEqual(receipts[0]!.receipt.transactionHash, receipts[1]!.receipt.transactionHash)
          })))

      it.effect("submits a queued operation once when flush and sendBundleNow overlap", () =>
        withBundler({ bundling: "manual", executors: 2 }, (bundler, l1) =>
          Effect.gen(function*() {
            const [account] = yield* accounts(l1, 1)
            const hash = yield* send(bundler, marker(account!))
            const [flushed, sent] = yield* Effect.all([
              bundler.flush,
              bundler.request({ method: "debug_bundler_sendBundleNow" })
            ], { concurrency: "unbounded" })
            const receipt = yield* receiptOf(bundler, hash)

            assert.isTrue(receipt?.success)
            assert.deepStrictEqual([...flushed, sent].filter((result) => result !== "ok"), [
              receipt!.receipt.transactionHash
            ])
          })))

      it.effect("replaces an op that raises both fees by 10%, and refuses 9%", () =>
        withBundler({ bundling: "manual" }, (bundler, l1) =>
          Effect.gen(function*() {
            const [account] = yield* accounts(l1, 1)
            const fees = (percent: number) => ({
              maxFeePerGas: (BigInt(10) ** BigInt(10) * BigInt(percent)) / BigInt(100),
              maxPriorityFeePerGas: (BigInt(10) ** BigInt(9) * BigInt(percent)) / BigInt(100)
            })
            yield* send(bundler, marker(account!, BigInt(0), fees(100)))
            const underpriced = yield* Effect.flip(send(bundler, marker(account!, BigInt(0), fees(109))))
            yield* send(bundler, marker(account!, BigInt(0), fees(110)))
            const queued = yield* bundler.dumpMempool()

            assert.strictEqual(codeOf(underpriced), -32602)
            assert.strictEqual(queued.length, 1)
            assert.strictEqual(BigInt(queued[0]!.maxFeePerGas), fees(110).maxFeePerGas)
          })))

      it.effect("queues a sender's next sequences behind the first, up to four", () =>
        withBundler({ bundling: "manual" }, (bundler, l1) =>
          Effect.gen(function*() {
            const [account] = yield* accounts(l1, 1)
            for (let nonce = 0; nonce < 4; nonce++) yield* send(bundler, marker(account!, BigInt(nonce)))
            const fifth = yield* Effect.flip(send(bundler, marker(account!, BigInt(4))))
            const gap = yield* Effect.flip(send(bundler, marker(account!, BigInt(9))))
            const bundles = yield* bundler.flush

            assert.strictEqual(codeOf(fifth), -32602)
            assert.strictEqual(codeOf(gap), -32602)
            // One op per sender and key per bundle: four bundles, in order.
            assert.strictEqual(bundles.length, 4)
            assert.deepStrictEqual(yield* bundler.dumpMempool(), [])
          })))

      it.effect("refuses an op whose nonce the chain already used as the EntryPoint does (AA25, -32500)", () =>
        withBundler({ bundling: "immediate" }, (bundler, l1) =>
          Effect.gen(function*() {
            const [account] = yield* accounts(l1, 1)
            yield* send(bundler, marker(account!, BigInt(0)))
            const stale = yield* Effect.flip(send(bundler, marker(account!, BigInt(0))))

            assert.strictEqual(codeOf(stale), -32500)
            assert.include(stale.message, "AA25")
          })))

      it.effect("bundles one sender's ops on different nonce keys together", () =>
        withBundler({ bundling: "manual" }, (bundler, l1) =>
          Effect.gen(function*() {
            const [account] = yield* accounts(l1, 1)
            const key = (k: bigint) => k << BigInt(64)
            yield* send(bundler, marker(account!, key(BigInt(1))))
            yield* send(bundler, marker(account!, key(BigInt(2))))
            const bundles = yield* bundler.flush

            assert.strictEqual(bundles.length, 1)
          })))

      it.effect("expires a queued op on chain time, and holds one until its validAfter", () =>
        withBundler({ bundling: "manual" }, (bundler, l1) =>
          Effect.gen(function*() {
            const now = (yield* l1.use((client) => client.getBlock())).timestamp
            const [expiring] = yield* accounts(l1, 1, validity({ validUntil: now + BigInt(100) }))
            const [waiting] = yield* accounts(l1, 1, validity({ validAfter: now + BigInt(100) }))
            yield* send(bundler, marker(waiting!))
            const early = yield* bundler.flush
            const expiringHash = yield* send(bundler, marker(expiring!))
            yield* ChainClock.advance(Local, "200 seconds")
            const queued = yield* bundler.dumpMempool()
            const later = yield* bundler.flush

            assert.deepStrictEqual(early, [])
            assert.deepStrictEqual(queued.map((op) => op.sender), [waiting])
            assert.strictEqual(later.length, 1)
            assert.deepInclude(
              yield* bundler.request({ method: "pimlico_getUserOperationStatus", params: [expiringHash] }),
              { status: "rejected" }
            )
          })))

      it.effect("drops an op that became invalid while queued, and bundles the rest", () =>
        withBundler({ bundling: "manual" }, (bundler, l1) =>
          Effect.gen(function*() {
            const [broke, fine] = yield* accounts(l1, 2)
            const brokeHash = yield* send(bundler, marker(broke!))
            const fineHash = yield* send(bundler, marker(fine!))
            // The account can no longer pay its prefund.
            yield* l1.setBalance({ address: broke!, value: BigInt(0) })
            yield* bundler.flush

            assert.isTrue((yield* receiptOf(bundler, fineHash))!.success)
            assert.isNull(yield* receiptOf(bundler, brokeHash))
            assert.deepInclude(
              yield* bundler.request({ method: "pimlico_getUserOperationStatus", params: [brokeHash] }),
              { status: "rejected" }
            )
          })))

      it.effect("bundles on its own in auto mode", () =>
        withBundler({ bundling: "auto" }, (bundler, l1) =>
          Effect.gen(function*() {
            const queued = yield* accounts(l1, 3)
            const hashes = yield* Effect.forEach(queued, (account) => send(bundler, marker(account)))
            // viem's receipt wait (50 ms polling) is how a client sees auto bundling; nothing calls flush.
            const receipts = yield* l1.use(async (client) => {
              const bundlerClient = createBundlerClient({ client, transport: bundler.transport, pollingInterval: 50 })
              return Promise.all(
                hashes.map((hash) => bundlerClient.waitForUserOperationReceipt({ hash, timeout: 4_000 }))
              )
            })

            assert.isTrue(receipts.every((receipt) => receipt.success))
          })))

      it.effect("switches bundling mode at once", () =>
        withBundler({ bundling: "manual" }, (bundler, l1) =>
          Effect.gen(function*() {
            const [account] = yield* accounts(l1, 1)
            yield* bundler.request({ method: "debug_bundler_setBundlingMode", params: ["immediate"] })
            const hash = yield* send(bundler, marker(account!))

            assert.isTrue((yield* receiptOf(bundler, hash))!.success)
          })))
    }
  )
})
