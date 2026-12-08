import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Http from "node:http"
import type { AddressInfo } from "node:net"
import { entryPoint07Address, formatUserOperationRequest } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import { anvilServices } from "../../../anvil.test-utils.ts"
import { aaContracts, entryPointAddress, signedOperation, simpleAccount, type Version } from "../bundler.test-utils.ts"
import type { Case } from "./cases.ts"
import { deployProbes, operationFor } from "./probes.ts"

class Local extends Devnet.make("erc7562-budget").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

// A proxy in front of the chain that counts the bundler's requests by method.
const countingProxy = (target: string) =>
  Effect.acquireRelease(
    Effect.promise(() =>
      new Promise<{ readonly url: string; readonly counts: Map<string, number>; readonly server: Http.Server }>(
        (resolve) => {
          const counts = new Map<string, number>()
          const server = Http.createServer((request, response) => {
            const chunks: Array<Buffer> = []
            request.on("data", (chunk: Buffer) => chunks.push(chunk))
            request.on("end", async () => {
              const body = Buffer.concat(chunks).toString()
              const parsed = JSON.parse(body) as
                | { readonly method: string }
                | ReadonlyArray<{ readonly method: string }>
              for (const call of Array.isArray(parsed) ? parsed : [parsed]) {
                counts.set(call.method, (counts.get(call.method) ?? 0) + 1)
              }
              const forwarded = await fetch(target, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body
              })
              response.writeHead(forwarded.status, { "content-type": "application/json" })
              response.end(await forwarded.text())
            })
          })
          server.listen(
            0,
            "127.0.0.1",
            () => resolve({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, counts, server })
          )
        }
      )
    ),
    ({ server }) => Effect.promise(() => new Promise<void>((resolve) => server.close(() => resolve())))
  )

const plain: Case = { action: "", entity: "account", staked: false, expect: "ok" }
const sponsored: Case = { action: "", entity: "paymaster", staked: false, expect: "ok" }

// Steps a SimpleAccount deployment's validation traces, by EntryPoint (anvil 1.10.1). Gas schedules are pinned, so a
// count only changes with the code: more than 25 % above it fails.
const deploymentSteps: Readonly<Record<"0.6" | "0.7" | "0.9", number>> = { "0.6": 7_304, "0.7": 6_707, "0.9": 6_196 }

describe("full validation budget", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("an admission makes exactly the pinned node requests: one trace, no other simulation", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const probes = yield* deployProbes(l1)
          const proxy = yield* countingProxy(l1.rpcUrl)
          const bundler = yield* DevBundler.make({
            rpc: { url: proxy.url },
            validation: "full",
            bundling: "manual",
            http: false
          })
          const admit = Effect.fnUntraced(function*(scenario: Case, salt: number) {
            const op = formatUserOperationRequest(yield* operationFor(l1, probes, scenario, BigInt(salt)))
            proxy.counts.clear()
            yield* bundler.request({ method: "eth_sendUserOperation", params: [op, entryPoint07Address] })
            return Object.fromEntries([...proxy.counts.entries()].sort(([a], [b]) => a.localeCompare(b)))
          })
          // The first admission builds the simulation override, once per EntryPoint version.
          yield* admit(plain, 1)
          const account = yield* admit(plain, 2)
          const withPaymaster = yield* admit(sponsored, 3)

          // The nonce, the handleOps check and the code hashes; the pending block for the window, the mempool rules and
          // reputation.
          assert.deepStrictEqual(account, {
            debug_traceCall: 1,
            eth_call: 3,
            eth_getBlockByNumber: 3
          })
          // A paymaster adds its deposit (EREP-010).
          assert.deepStrictEqual(withPaymaster, { ...account, eth_call: account.eth_call + 1 })
        }).pipe(Effect.scoped))

      it.effect("a SimpleAccount deployment's trace stays under 64 KiB and within 25 % of its pinned steps", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const bundler = yield* DevBundler.make({ rpc: l1, validation: "full", bundling: "manual", http: false })
          const measured: Record<string, { readonly steps: number; readonly bytes: number }> = {}
          for (const version of ["0.6", "0.7", "0.9"] as const satisfies ReadonlyArray<Version>) {
            const op = yield* l1.use(async (client) => {
              const account = await simpleAccount(client, version, privateKeyToAccount(`0x${"b9".repeat(32)}`))
              return signedOperation(account, version, l1.chainId, { to: account.address })
            })
            const report = yield* DevBundler.validate(bundler, op, { entryPoint: entryPointAddress(version) })
            measured[version] = { steps: report.trace.steps, bytes: report.trace.bytes }
          }

          for (const version of ["0.6", "0.7", "0.9"] as const) {
            assert.isAtMost(measured[version]!.bytes, 64 * 1024, `v${version} payload`)
            assert.isAtMost(measured[version]!.steps, Math.floor(deploymentSteps[version] * 1.25), `v${version} steps`)
          }
        }).pipe(Effect.scoped))
    }
  )
})
