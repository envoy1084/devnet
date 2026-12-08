import { assert, describe, it, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import { decodeEventLog, type Hex, parseEther } from "viem"
import { createBundlerClient, formatUserOperationRequest, type UserOperation } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import * as Chain from "devnet/effect/Chain"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import { scanStart } from "devnet/effect/internal/bundler/lookup"
import * as Source from "devnet/effect/Source"

import { anvilServices, startAnvil } from "../anvil.test-utils.ts"
import { testAccountAbi } from "../fixtures/contracts/testAccount.ts"
import {
  aaContracts,
  deployTestAccount,
  entryPointAddress,
  simpleAccount,
  testAccountCalls,
  testAccountOperation
} from "./bundler/bundler.test-utils.ts"

class Local extends Devnet.make("bundler-lookup").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

const send = (bundler: DevBundler.Service, op: UserOperation) =>
  Effect.map(
    bundler.request({
      method: "eth_sendUserOperation",
      params: [formatUserOperationRequest(op), entryPointAddress("0.7")]
    }),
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

interface Receipt {
  readonly success: boolean
  readonly reason?: Hex
  readonly logs: ReadonlyArray<{ readonly topics: ReadonlyArray<Hex>; readonly data: Hex }>
}

describe("DevBundler lookups", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("answers viem's receipt and by-hash lookups", () =>
        withBundler({}, (bundler, l1) =>
          Effect.gen(function*() {
            const result = yield* l1.use(async (client) => {
              const account = await simpleAccount(client, "0.7", privateKeyToAccount(`0x${"d1".padStart(64, "0")}`))
              await client.request({
                method: "anvil_setBalance" as never,
                params: [account.address, "0x8ac7230489e80000"] as never
              })
              const bundlerClient = createBundlerClient({
                client,
                account,
                transport: bundler.transport,
                pollingInterval: 50
              })
              const hash = await bundlerClient.sendUserOperation({
                calls: [{ to: account.address, value: parseEther("0") }]
              })
              const receipt = await bundlerClient.waitForUserOperationReceipt({ hash })
              const byHash = await bundlerClient.getUserOperation({ hash })
              return { hash, receipt, byHash, sender: account.address }
            })

            assert.strictEqual(result.receipt.userOpHash, result.hash)
            assert.strictEqual(result.receipt.sender, result.sender)
            assert.strictEqual(result.byHash.userOperation.sender, result.sender)
            assert.strictEqual(result.byHash.transactionHash, result.receipt.receipt.transactionHash)
          })))

      it.effect("gives each op of a bundle its own logs", () =>
        withBundler({ bundling: "manual" }, (bundler, l1) =>
          Effect.gen(function*() {
            const accounts = yield* Effect.forEach([0, 1, 2], () => l1.use((client) => deployTestAccount(client)))
            const hashes = yield* Effect.forEach(accounts, (account, index) =>
              send(bundler, testAccountOperation(account, testAccountCalls.emitMarker(BigInt(index)))))
            const bundles = yield* bundler.flush
            const markers = yield* Effect.forEach(hashes, (hash) =>
              Effect.map(bundler.request({ method: "eth_getUserOperationReceipt", params: [hash] }), (receipt) =>
                (receipt as Receipt).logs.map((log) =>
                  decodeEventLog({ abi: testAccountAbi, data: log.data, topics: log.topics as never }).args
                )))

            assert.strictEqual(bundles.length, 1)
            assert.deepStrictEqual(markers, [[{ marker: BigInt(0) }], [{ marker: BigInt(1) }], [{ marker: BigInt(2) }]])
          })))

      it.effect("reports a reverted call as a failed op with its reason", () =>
        withBundler({}, (bundler, l1) =>
          Effect.gen(function*() {
            const account = yield* l1.use((client) => deployTestAccount(client))
            // With fixed gas, nothing estimates the call, so the reverting op is sent and included.
            const hash = yield* send(bundler, testAccountOperation(account, testAccountCalls.refuse(BigInt(9))))
            const receipt =
              (yield* bundler.request({ method: "eth_getUserOperationReceipt", params: [hash] })) as Receipt
            const status = yield* bundler.request({ method: "pimlico_getUserOperationStatus", params: [hash] })

            assert.isFalse(receipt.success)
            assert.isTrue(String(receipt.reason).startsWith("0x"))
            assert.deepInclude(status, { status: "failed" })
          })))

      it.effect("forgets an op the chain reverted away", () =>
        withBundler({}, (bundler, l1) =>
          Effect.gen(function*() {
            const account = yield* l1.use((client) => deployTestAccount(client))
            const snapshot = yield* l1.snapshot
            const hash = yield* send(bundler, testAccountOperation(account, testAccountCalls.emitMarker(BigInt(1))))
            yield* l1.revert(snapshot)

            assert.isNull(yield* bundler.request({ method: "eth_getUserOperationReceipt", params: [hash] }))
            assert.isNull(yield* bundler.request({ method: "eth_getUserOperationByHash", params: [hash] }))
            assert.deepInclude(
              yield* bundler.request({ method: "pimlico_getUserOperationStatus", params: [hash] }),
              { status: "not_found" }
            )
          })))

      it.effect("suggests one fee tier, from the pending base fee", () =>
        withBundler({ fees: { priorityFee: BigInt(5) } }, (bundler) =>
          Effect.gen(function*() {
            const price = (yield* bundler.request({ method: "pimlico_getUserOperationGasPrice" })) as Record<
              string,
              { readonly maxPriorityFeePerGas: Hex }
            >

            assert.deepStrictEqual(price.slow, price.fast)
            assert.deepStrictEqual(price.standard, price.fast)
            assert.strictEqual(price.fast!.maxPriorityFeePerGas, "0x5")
          })))
    }
  )

  it.live("scans a fork's logs from the block after the fork only", () =>
    Effect.scoped(Effect.gen(function*() {
      const upstream = yield* startAnvil()
      class Forked extends Devnet.make("bundler-fork").add({
        l1: Chain.ethereum({ source: Source.fork({ url: Redacted.make(upstream.rpcUrl), blockNumber: BigInt(0) }) })
      }) {}
      const context = yield* Layer.build(Devnet.layer(Forked))
      const l1 = yield* Effect.provideContext(Devnet.chain(Forked, "l1"), context)

      assert.strictEqual(yield* Effect.orDie(scanStart(l1.client)), "0x1")
    })).pipe(Effect.provide(anvilServices)))
})
