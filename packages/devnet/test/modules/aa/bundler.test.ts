import { assert, describe, it, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { http, parseEther, parseGwei } from "viem"
import { createBundlerClient, formatUserOperationRequest } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import * as Bundler from "devnet/effect/Bundler"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Snapshot from "devnet/effect/Snapshot"
import * as Units from "devnet/effect/Units"
import { aa, entryPointAddresses } from "devnet/modules/aa"

import { anvilServices } from "../../anvil.test-utils.ts"
import {
  deployTestAccount,
  simpleAccount,
  testAccountCalls,
  testAccountOperation
} from "../../effect/bundler/bundler.test-utils.ts"

class Local extends Devnet.make("aa-bundler").add({ l1: Chain.ethereum(), app: Chain.ethereum() }).enable(
  aa({ chains: ["app"], entryPoints: ["0.7", "0.8"], bundler: Bundler.dev({ bundling: "manual" }) })
) {}

const recipient = "0x00000000000000000000000000000000000000ab"

const rpc = (url: string, method: string) =>
  Effect.promise(() =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method })
    }).then((response) => response.json() as Promise<{ readonly result: unknown }>)
  )

describe("aa bundler", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("starts a bundler on the chains it lists, serving the selected EntryPoints over HTTP and in process", () =>
        Effect.gen(function*() {
          const app = yield* Devnet.chain(Local, "app")
          const l1 = yield* Devnet.chain(Local, "l1")
          const bundler = app.aa.bundler!
          const overHttp = yield* rpc(bundler.url, "eth_supportedEntryPoints")
          const inProcess = yield* Effect.promise(() =>
            bundler.client().request({ method: "eth_supportedEntryPoints" })
          )
          const health = yield* Effect.promise(() => fetch(new URL("/health", bundler.url)))

          assert.isFalse("aa" in l1)
          assert.strictEqual(bundler.kind, "dev")
          assert.match(bundler.url, /^http:\/\/127\.0\.0\.1:\d+\/bundler$/)
          assert.deepStrictEqual(overHttp.result, [entryPointAddresses["0.7"], entryPointAddresses["0.8"]])
          assert.deepStrictEqual(inProcess, overHttp.result)
          assert.strictEqual(health.status, 200)
        }))

      it.effect("bundles a SimpleAccount operation through its client, then flush", () =>
        Snapshot.isolated(
          Effect.gen(function*() {
            const app = yield* Devnet.chain(Local, "app")
            const bundler = app.aa.bundler!
            const result = yield* app.use(async (client) => {
              const account = await simpleAccount(client, "0.7", privateKeyToAccount(`0x${"a7".padStart(64, "0")}`))
              await client.request({
                method: "anvil_setBalance" as never,
                params: [account.address, "0x8ac7230489e80000"] as never
              })
              return {
                client: bundler.client({ account }),
                hash: await bundler.client({ account }).sendUserOperation({
                  calls: [{ to: recipient, value: parseEther("0.5") }]
                })
              }
            })
            yield* bundler.flush
            const receipt = yield* Effect.promise(() => result.client.getUserOperationReceipt({ hash: result.hash }))

            assert.isTrue(receipt.success)
            assert.strictEqual(yield* app.use((client) => client.getBalance({ address: recipient })), parseEther("0.5"))
          }),
          Local
        ))

      it.effect("bundles on receipt after replay without flushing other ops on repeated reads", () =>
        Snapshot.isolated(
          Effect.gen(function*() {
            const app = yield* Devnet.chain(Local, "app")
            const bundler = app.aa.bundler!
            const client = bundler.client({ bundleOnReceipt: true })
            const sender = yield* app.use((client) => deployTestAccount(client))
            const send = (nonce: bigint) =>
              app.use(() =>
                client.request({
                  method: "eth_sendUserOperation",
                  params: [
                    formatUserOperationRequest(
                      testAccountOperation(sender, testAccountCalls.emitMarker(nonce), { nonce })
                    ),
                    entryPointAddresses["0.7"]
                  ]
                })
              )
            const snapshot = yield* Snapshot.take(Local)
            const hash = yield* send(BigInt(0))
            const queued = yield* Snapshot.take(Local)
            const receipt = app.use(() => client.getUserOperationReceipt({ hash }))
            assert.isTrue((yield* receipt).success)

            yield* Snapshot.revert(Local, queued)
            assert.isTrue((yield* receipt).success)
            yield* send(BigInt(1))
            assert.isTrue((yield* receipt).success)
            assert.lengthOf(yield* bundler.dumpMempool(), 1)

            yield* Snapshot.revert(Local, snapshot)
            assert.strictEqual(yield* send(BigInt(0)), hash)
            assert.isTrue((yield* receipt).success)
          }),
          Local
        ))

      it.effect("restores the bundler's mempool with the devnet's snapshots", () =>
        Effect.gen(function*() {
          const app = yield* Devnet.chain(Local, "app")
          const bundler = app.aa.bundler!
          const account = yield* app.use((client) => deployTestAccount(client))
          const snapshot = yield* Snapshot.take(Local)
          yield* app.use((client) =>
            createBundlerClient({ client, transport: bundler.transport }).request({
              method: "eth_sendUserOperation",
              params: [
                formatUserOperationRequest(testAccountOperation(account, testAccountCalls.emitMarker(BigInt(1)))),
                entryPointAddresses["0.7"]
              ]
            } as never) as Promise<unknown>
          )
          const queued = yield* app.use((client) =>
            createBundlerClient({ client, transport: http(bundler.url) }).request({
              method: "debug_bundler_dumpMempool",
              params: [entryPointAddresses["0.7"]]
            } as never)
          )
          yield* Snapshot.revert(Local, snapshot)
          const after = yield* app.use((client) =>
            createBundlerClient({ client, transport: bundler.transport }).request({
              method: "debug_bundler_dumpMempool",
              params: [entryPointAddresses["0.7"]]
            } as never)
          )

          assert.lengthOf(queued as ReadonlyArray<unknown>, 1)
          assert.deepStrictEqual(after, [])
        }))

      it.effect("uses the main process's bundler and paymaster in a worker, without setup", () =>
        Effect.gen(function*() {
          const shared = yield* Devnet.chain(Local, "app")
          const manifest = structuredClone(yield* Devnet.describe(Local))
          const block = yield* shared.use((client) => client.getBlockNumber())
          const snapshot = yield* Snapshot.take(Local)
          const worker = yield* Effect.gen(function*() {
            const app = yield* Devnet.chain(Local, "app")
            yield* app.aa.bundler!.flush
            yield* app.aa.paymaster!.setPolicy({ id: "devnet", sponsor: "never" })
            const refused = yield* Effect.flip(app.aa.paymaster!.setPolicy({ id: "custom", sponsor: () => true }))
            return {
              url: app.aa.bundler!.url,
              paymaster: app.aa.paymaster!.url,
              entryPoint: app.aa.entryPoints["0.7"].address,
              refused
            }
          }).pipe(Effect.provide(Devnet.layerAttach(Local, manifest)))
          const sponsored = yield* shared.use(async (client) => {
            const account = await simpleAccount(client, "0.7", privateKeyToAccount(`0x${"a5".padStart(64, "0")}`))
            return shared.aa.bundler!.client({ account, sponsor: true }).prepareUserOperation({
              calls: [{ to: recipient, value: BigInt(0) }]
            }).then(() => undefined, (error: Error) => error.message)
          })
          yield* Snapshot.revert(Local, snapshot)

          assert.strictEqual(worker.url, shared.aa.bundler!.url)
          assert.strictEqual(worker.paymaster, shared.aa.paymaster!.url)
          assert.strictEqual(worker.entryPoint, entryPointAddresses["0.7"])
          assert.strictEqual(worker.refused.reason._tag, "Unsupported")
          assert.include(sponsored, "devnet")
          assert.strictEqual(yield* shared.use((client) => client.getBlockNumber()), block)
        }))
    }
  )

  it.live("sets up and bundles on chains with an L2-like base fee or no minimum tip", () =>
    Effect.scoped(Effect.gen(function*() {
      class LowFees extends Devnet.make("aa-low-fees").add({
        lowBase: Chain.ethereum({ anvil: { evm: { baseFee: Units.Wei(BigInt(1_000_000)) } } }),
        noTip: Chain.ethereum({ anvil: { evm: { disableMinPriorityFee: true } } })
      }).enable(
        aa({
          chains: ["lowBase", "noTip"],
          entryPoints: ["0.7"],
          accounts: ["simple", "kernel@3.3"],
          paymaster: false,
          bundler: Bundler.dev()
        })
      ) {}
      const context = yield* Layer.build(Devnet.layer(LowFees))

      for (const name of ["lowBase", "noTip"] as const) {
        const chain = yield* Effect.provideContext(Devnet.chain(LowFees, name), context)
        const receipt = yield* chain.use(async (client) => {
          const account = await simpleAccount(client, "0.7", privateKeyToAccount(`0x${"a8".padStart(64, "0")}`))
          await client.request({
            method: "anvil_setBalance" as never,
            params: [account.address, "0x8ac7230489e80000"] as never
          })
          const bundler = chain.aa.bundler!.client({ account })
          const hash = await bundler.sendUserOperation({ calls: [{ to: recipient, value: parseEther("0.5") }] })
          return bundler.waitForUserOperationReceipt({ hash })
        })

        assert.isTrue(receipt.success, name)
        // The operation pays the chain's fees, not anvil's 1 gwei default tip.
        assert.isBelow(Number(receipt.actualGasCost / receipt.actualGasUsed), Number(parseGwei("0.01")), name)
      }
    })).pipe(Effect.provide(anvilServices)))

  it.live("starts no bundler with bundler: \"none\"", () =>
    Effect.scoped(Effect.gen(function*() {
      class Bare extends Devnet.make("aa-no-bundler").add({ l1: Chain.ethereum() }).enable(
        aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"], paymaster: false, bundler: "none" })
      ) {}
      const context = yield* Layer.build(Devnet.layer(Bare))
      const l1 = yield* Effect.provideContext(Devnet.chain(Bare, "l1"), context)

      assert.isUndefined(l1.aa.bundler)
    })).pipe(Effect.provide(anvilServices)))

  it.live("fails with Unsupported for a bundler kind no backend is registered for", () =>
    Effect.scoped(Effect.gen(function*() {
      const unknown = { ...Bundler.dev(), kind: "custom" as unknown as Bundler.Kind }
      class Unknown extends Devnet.make("aa-unknown").add({ l1: Chain.ethereum() }).enable(
        aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"], paymaster: false, bundler: unknown })
      ) {}
      const error = yield* Effect.flip(Layer.build(Devnet.layer(Unknown)))

      const cause = (error.reason as { readonly cause?: { readonly reason?: unknown } }).cause

      assert.strictEqual(error.reason._tag, "ModuleFailed")
      assert.deepInclude(cause?.reason, { _tag: "Unsupported", capability: "bundler:custom" })
    })).pipe(Effect.provide(anvilServices)))
})
