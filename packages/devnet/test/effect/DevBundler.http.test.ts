import { assert, describe, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Layer from "effect/Layer"
import { http, parseEther } from "viem"
import { createBundlerClient, formatUserOperationRequest } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import * as Chain from "devnet/effect/Chain"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import * as Isolation from "devnet/effect/Isolation"
import * as Snapshot from "devnet/effect/Snapshot"

import { anvilServices } from "../anvil.test-utils.ts"
import {
  aaContracts,
  deployTestAccount,
  entryPointAddress,
  simpleAccount,
  testAccountCalls,
  testAccountOperation
} from "./bundler/bundler.test-utils.ts"

class Local extends Devnet.make("bundler-http").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

const recipient = "0x00000000000000000000000000000000000000ee"

const withBundler = <A, E, R>(
  options: Omit<DevBundler.Options, "rpc">,
  body: (bundler: DevBundler.Service, l1: Chain.Handle) => Effect.Effect<A, E, R>
) =>
  Effect.scoped(Effect.gen(function*() {
    const l1 = yield* Devnet.chain(Local, "l1")
    yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
    return yield* body(yield* DevBundler.make({ rpc: l1, ...options }), l1)
  }))

const post = (url: string, body: string) =>
  Effect.promise(() =>
    fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body }).then((response) =>
      response.json()
    )
  )

describe("DevBundler HTTP", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("serves viem's http transport on a free local port", () =>
        withBundler({}, (bundler, l1) =>
          Effect.gen(function*() {
            const result = yield* l1.use(async (client) => {
              const account = await simpleAccount(client, "0.7", privateKeyToAccount(`0x${"e1".padStart(64, "0")}`))
              await client.request({
                method: "anvil_setBalance" as never,
                params: [account.address, "0x8ac7230489e80000"] as never
              })
              const bundlerClient = createBundlerClient({ client, account, transport: http(bundler.url) })
              const hash = await bundlerClient.sendUserOperation({
                calls: [{ to: recipient, value: parseEther("0.25") }]
              })
              return {
                receipt: await bundlerClient.getUserOperationReceipt({ hash }),
                balance: await client.getBalance({ address: recipient })
              }
            })

            assert.match(bundler.url!, /^http:\/\/127\.0\.0\.1:\d+$/)
            assert.isTrue(result.receipt.success)
            assert.strictEqual(result.balance, parseEther("0.25"))
          })))

      it.effect("answers batches, health checks and malformed bodies", () =>
        withBundler({}, (bundler) =>
          Effect.gen(function*() {
            const url = bundler.url!
            const batch = yield* post(
              url,
              JSON.stringify([
                { jsonrpc: "2.0", id: 1, method: "eth_chainId" },
                { jsonrpc: "2.0", id: 2, method: "eth_supportedEntryPoints" }
              ])
            )
            const malformed = yield* post(url, "{")
            const health = yield* Effect.promise(() => fetch(`${url}/health`))
            // A form post from a web page (a "simple" cross-origin request) is refused.
            const fromPage = yield* Effect.promise(() =>
              fetch(url, { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" })
            )

            assert.strictEqual(fromPage.status, 415)
            assert.deepStrictEqual((batch as ReadonlyArray<{ readonly id: number }>).map((entry) => entry.id), [1, 2])
            assert.deepInclude(malformed, { error: { code: -32700, message: "parse error" } })
            assert.strictEqual(health.status, 200)
          })))

      it.effect("serves no HTTP with http: false", () =>
        withBundler({ http: false }, (bundler) => Effect.sync(() => assert.isUndefined(bundler.url))))

      it.effect("mounts its routes on another router at a path", () =>
        withBundler({ http: false }, (bundler) =>
          Effect.gen(function*() {
            const { handler, dispose } = HttpRouter.toWebHandler(DevBundler.routes(bundler, { path: "/rpc" }), {
              disableLogger: true
            })
            const response = yield* Effect.promise(() =>
              handler(
                new Request("http://localhost/rpc", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "eth_chainId" })
                })
              ).then((answer) => answer.json())
            )
            const health = yield* Effect.promise(() => handler(new Request("http://localhost/rpc/health")))
            yield* Effect.promise(dispose)

            assert.deepInclude(response, { id: 7, result: `0x${bundler.chainId.toString(16)}` })
            assert.strictEqual(health.status, 200)
          })))

      it.effect("restores its mempool with the devnet's snapshots once registered", () =>
        withBundler({ bundling: "manual" }, (bundler, l1) =>
          Effect.gen(function*() {
            const registry = yield* Isolation.registry(Local)
            yield* registry.register(bundler.participant)
            const account = yield* l1.use((client) => deployTestAccount(client))
            const snapshot = yield* Snapshot.take(Local)
            yield* bundler.request({
              method: "eth_sendUserOperation",
              params: [
                formatUserOperationRequest(testAccountOperation(account, testAccountCalls.emitMarker(BigInt(1)))),
                entryPointAddress("0.7")
              ]
            })
            const queued = yield* bundler.dumpMempool()
            yield* Snapshot.revert(Local, snapshot)

            assert.strictEqual(queued.length, 1)
            assert.deepStrictEqual(yield* bundler.dumpMempool(), [])
          })))
    }
  )
})
