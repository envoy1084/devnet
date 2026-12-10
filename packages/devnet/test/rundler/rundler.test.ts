import { assert, describe, it, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Sidecar from "devnet/effect/Sidecar"
import { aa, rundler } from "devnet/modules/aa"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { execFileSync } from "node:child_process"
import { http, parseEther } from "viem"
import { createBundlerClient } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import { anvilServices } from "../anvil.test-utils.ts"

const services = Layer.provideMerge(Sidecar.layerProcess, anvilServices)
const recipient = "0x00000000000000000000000000000000000000ab"
const genesis = 1767225600
const owner = (seed: number) => privateKeyToAccount(`0x${seed.toString(16).padStart(64, "0")}`)

class WithRundler extends Devnet.make("rundler").add({ l1: Chain.ethereum() }).enable(
  aa({
    chains: ["l1"],
    entryPoints: ["0.7", "0.8"],
    accounts: ["simple", "simple7702", "kernel@3.3"],
    bundler: rundler()
  })
) {}

const rundlerCommandLines = () =>
  execFileSync("ps", ["-ax", "-o", "args="], { encoding: "utf8" })
    .split("\n")
    .filter((line) => /\brundler node\b/.test(line) && line.includes("--node_http"))

describe("Rundler backend", () => {
  layer(Layer.provideMerge(Devnet.layer(WithRundler), services), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("runs one Rundler per EntryPoint on 127.0.0.1, with no key on the command line", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(WithRundler, "l1")
          const commands = rundlerCommandLines()
          const head = yield* l1.use((client) => client.getBlockNumber())
          const chainId = yield* l1.use(() => l1.aa.bundler!.client().request({ method: "eth_chainId" }))

          assert.match(l1.aa.bundler!.url, /^http:\/\/127\.0\.0\.1:\d+$/)
          assert.strictEqual(Number(chainId), l1.chainId)
          assert.lengthOf(commands, 2)
          assert.deepStrictEqual(commands.filter((command) => /0x[0-9a-f]{64}/i.test(command)), [])
          assert.deepStrictEqual(commands.filter((command) => !command.includes("--metrics.host 127.0.0.1")), [])
          assert.isAtLeast(Number(head), 100)
        }))

      it.effect("refuses Simple7702 operations: viem's 7702 factory marker is not Rundler 0.11's (documented limit)", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(WithRundler, "l1")
          const account = yield* l1.aa.accounts.simple7702({ owner: owner(0x7a6), entryPoint: "0.8" })
          const refused = yield* Effect.flip(
            l1.aa.sendUserOperation({ account, calls: [{ to: recipient, value: BigInt(0) }], sponsor: true })
          )

          assert.include(refused.message, "Invalid params")
        }))

      it.effect("refuses a Kernel 3.3 deploy through its FactoryStaker: Rundler 0.11 wants the factory's own CREATE2 (documented limit)", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(WithRundler, "l1")
          const account = yield* l1.aa.accounts.kernel({ owner: owner(0x7a7) })
          const refused = yield* Effect.flip(
            l1.aa.sendUserOperation({ account, calls: [{ to: recipient, value: BigInt(0) }], sponsor: true })
          )

          assert.include(refused.message, "account uses banned opcode: CREATE2")
          assert.include(refused.message, "rundler({ safeMode: false })")
        }))

      it.effect("flushes queued operations on two EntryPoints", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(WithRundler, "l1")
          const bundler = l1.aa.bundler!
          const hashes = yield* Effect.forEach([[0x7a3, "0.7"], [0x7a4, "0.8"]] as const, ([seed, entryPoint]) =>
            Effect.gen(function*() {
              const account = yield* l1.aa.accounts.simple({ owner: owner(seed), entryPoint })
              yield* l1.setBalance({ address: account.address, value: parseEther("1") })
              return yield* l1.use(() =>
                bundler.client({ account }).sendUserOperation({ calls: [{ to: recipient, value: BigInt(0) }] })
              )
            }))
          yield* bundler.flush
          const receipts = yield* Effect.forEach(hashes, (hash) =>
            l1.use(() =>
              bundler.client().request({ method: "eth_getUserOperationReceipt", params: [hash] })
            ))

          assert.isTrue(receipts.every((receipt) =>
            receipt !== null && receipt.success
          ))
        }))

      it.effect("lands an operation from a client of its own once that client waits for the receipt", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(WithRundler, "l1")
          const account = yield* l1.aa.accounts.simple({ owner: owner(0x7a5) })
          yield* l1.setBalance({ address: account.address, value: parseEther("1") })
          const client = createBundlerClient({
            account,
            client: l1.client,
            transport: http(l1.aa.bundler!.url),
            pollingInterval: 50
          })

          const receipt = yield* l1.use(async () =>
            client.waitForUserOperationReceipt({
              hash: await client.sendUserOperation({ calls: [{ to: recipient, value: BigInt(0) }] })
            })
          )

          assert.isTrue(receipt.success)
        }))
    }
  )

  it.live("lands a Kernel 3.3 deploy through its FactoryStaker with safeMode: false", () =>
    Effect.gen(function*() {
      class Unsafe extends Devnet.make("rundler-unsafe").add({ l1: Chain.ethereum() }).enable(
        aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["kernel@3.3"], bundler: rundler({ safeMode: false }) })
      ) {}
      const sent = yield* Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Unsafe, "l1")
        const account = yield* l1.aa.accounts.kernel({ owner: owner(0x7a7) })
        return yield* l1.aa.sendUserOperation({ account, calls: [{ to: recipient, value: BigInt(0) }], sponsor: true })
      }).pipe(Effect.provide(Devnet.layer(Unsafe)))

      assert.isTrue(sent.receipt.success)
    }).pipe(Effect.provide(services)))

  it.live("checks validity windows against the wall clock, so chain-time windows are refused (documented limit)", () =>
    Effect.gen(function*() {
      class Windowed extends Devnet.make("rundler-window").add({ l1: Chain.ethereum() }).enable(
        aa({
          chains: ["l1"],
          entryPoints: ["0.7"],
          accounts: ["simple"],
          bundler: rundler(),
          paymaster: { validity: { validUntil: genesis + 3 * 86_400 } }
        })
      ) {}
      const refused = yield* Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Windowed, "l1")
        const account = yield* l1.aa.accounts.simple({ owner: owner(0x7a5) })
        return yield* Effect.flip(
          l1.aa.sendUserOperation({ account, calls: [{ to: recipient, value: BigInt(0) }], sponsor: true })
        )
      }).pipe(Effect.provide(Devnet.layer(Windowed)))

      assert.match(refused.message, /expire|valid/i)
      assert.include(refused.message, "Rundler checks validity windows against the wall clock")
    }).pipe(Effect.provide(services)))
})
