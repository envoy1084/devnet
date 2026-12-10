import { assert, describe, it, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as ChainClock from "devnet/effect/ChainClock"
import * as Devnet from "devnet/effect/Devnet"
import * as Sidecar from "devnet/effect/Sidecar"
import * as Snapshot from "devnet/effect/Snapshot"
import { aa, alto } from "devnet/modules/aa"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Stream from "effect/Stream"
import { execFileSync } from "node:child_process"
import * as Fs from "node:fs"
import { http, parseEther } from "viem"
import { createBundlerClient } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import { anvilServices } from "../anvil.test-utils.ts"

const services = Layer.provideMerge(Sidecar.layerProcess, anvilServices)
const recipient = "0x00000000000000000000000000000000000000ab"
const genesis = 1767225600

class WithAlto extends Devnet.make("alto").add({ l1: Chain.ethereum() }).enable(
  aa({ chains: ["l1"], entryPoints: ["0.7", "0.8"], accounts: ["simple"], bundler: alto() })
) {}

const owner = (seed: number) => privateKeyToAccount(`0x${seed.toString(16).padStart(64, "0")}`)

// The command line of the Alto process serving `url`, as `ps` shows it to any user of the machine.
const altoCommandLine = () =>
  execFileSync("ps", ["-ax", "-o", "args="], { encoding: "utf8" })
    .split("\n")
    .filter((line) => line.trimStart().startsWith(process.execPath) && line.includes("esm/cli/alto.js"))

describe("Alto backend", () => {
  layer(Layer.provideMerge(Devnet.layer(WithAlto), services), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("serves its EntryPoints on 127.0.0.1 (one Alto each), with keys in private config files only", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(WithAlto, "l1")
          const url = l1.aa.bundler!.url
          const served = yield* l1.use(() =>
            fetch(url, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_supportedEntryPoints", params: [] })
            }).then((response) => response.json() as Promise<{ readonly result: ReadonlyArray<string> }>)
          )
          const commands = altoCommandLine()
          const configFiles = commands.map((command) => /--config (\S+)/.exec(command)![1]!)

          assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
          assert.deepStrictEqual(served.result, [l1.aa.entryPoints["0.7"].address, l1.aa.entryPoints["0.8"].address])
          assert.isAtLeast(commands.length, 2)
          assert.deepStrictEqual(commands.filter((command) => /0x[0-9a-f]{64}/i.test(command)), [])
          assert.deepStrictEqual(
            configFiles.map((file) => Fs.statSync(file).mode & 0o777),
            configFiles.map(() => 0o600)
          )
        }))

      it.effect("merges each Alto's log lines into the devnet's logs, under the chain", () =>
        Effect.gen(function*() {
          const handle = yield* Devnet.tag(WithAlto)

          const [line] = yield* handle.logs.pipe(
            Stream.filter((line) => line.source === "alto-0.8"),
            Stream.take(1),
            Stream.runCollect
          )

          assert.strictEqual(line?.chain, "l1")
        }))

      it.effect("flushes two queued operations and returns once both have receipts", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(WithAlto, "l1")
          const bundler = l1.aa.bundler!
          // Self-paying: Alto 0.0.21 in safe mode refuses a second sponsored account creation while another is queued
          // (it validates it together with the paymaster's pending operations).
          const hashes = yield* Effect.forEach([0xa12, 0xa13], (seed) =>
            Effect.gen(function*() {
              const account = yield* l1.aa.accounts.simple({ owner: owner(seed) })
              yield* l1.setBalance({ address: account.address, value: parseEther("1") })
              return yield* l1.use(() =>
                bundler.client({ account }).sendUserOperation({ calls: [{ to: recipient, value: BigInt(0) }] })
              )
            }))
          yield* bundler.flush
          const receipts = yield* Effect.forEach(hashes, (hash) =>
            l1.use(() => bundler.client().request({ method: "eth_getUserOperationReceipt", params: [hash] })))

          assert.isTrue(receipts.every((receipt) =>
            receipt !== null && receipt.success
          ))
        }))

      it.effect("flushes operations one account sent on several nonce keys", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(WithAlto, "l1")
          const bundler = l1.aa.bundler!
          const account = yield* l1.aa.accounts.simple({ owner: owner(0xa15) })
          yield* l1.setBalance({ address: account.address, value: parseEther("1") })
          yield* l1.aa.deploy(account)
          const client = bundler.client({ account })
          const hashes = yield* Effect.forEach([1, 2, 3], (key) =>
            l1.use(async () =>
              client.sendUserOperation({
                calls: [{ to: recipient, value: BigInt(0) }],
                nonce: await account.getNonce({ key: BigInt(key) })
              })
            ))
          yield* bundler.flush
          const receipts = yield* Effect.forEach(hashes, (hash) =>
            l1.use(() => bundler.client().request({ method: "eth_getUserOperationReceipt", params: [hash] })))

          assert.deepStrictEqual(
            receipts.map((receipt) =>
              receipt?.success
            ),
            [true, true, true]
          )
        }))

      it.effect("lands an operation from a client of its own once that client waits for the receipt", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(WithAlto, "l1")
          const account = yield* l1.aa.accounts.simple({ owner: owner(0xa16) })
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

      it.effect("holds an operation from a client of its own once a test sets bundling to manual, until a revert", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(WithAlto, "l1")
          const bundler = l1.aa.bundler!
          const account = yield* l1.aa.accounts.simple({ owner: owner(0xa19) })
          yield* l1.setBalance({ address: account.address, value: parseEther("1") })
          const client = createBundlerClient({
            account,
            client: l1.client,
            transport: http(bundler.url),
            pollingInterval: 50
          })
          const snapshot = yield* Snapshot.take(WithAlto)

          yield* bundler.setBundling("manual")
          const hash = yield* l1.use(() => client.sendUserOperation({ calls: [{ to: recipient, value: BigInt(0) }] }))
          const held = yield* l1.use(() => client.getUserOperationReceipt({ hash }).catch(() => null))
          yield* bundler.flush
          const flushed = yield* l1.use(() => client.getUserOperationReceipt({ hash }))
          yield* Snapshot.revert(WithAlto, snapshot)
          const afterRevert = yield* l1.use(async () =>
            client.waitForUserOperationReceipt({
              hash: await client.sendUserOperation({ calls: [{ to: recipient, value: BigInt(0) }] })
            })
          )

          assert.isNull(held)
          assert.isTrue(flushed.success)
          assert.isTrue(afterRevert.success)
        }))

      it.effect("keeps an operation its own client sent queued until flush, receipt requests included", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(WithAlto, "l1")
          const bundler = l1.aa.bundler!
          const account = yield* l1.aa.accounts.simple({ owner: owner(0xa17) })
          yield* l1.setBalance({ address: account.address, value: parseEther("1") })
          const hash = yield* l1.use(() =>
            bundler.client({ account }).sendUserOperation({ calls: [{ to: recipient, value: BigInt(0) }] })
          )
          const receiptOf = l1.use(() =>
            bundler.client().request({ method: "eth_getUserOperationReceipt", params: [hash] })
          )

          const queued = yield* receiptOf
          const pending = yield* bundler.dumpMempool(account.entryPoint.address)
          yield* bundler.flush

          assert.isNull(queued)
          assert.include(pending.map((op) => (op as { readonly sender: string }).sender), account.address)
          assert.isTrue((yield* receiptOf)?.success)
        }))

      it.effect("lets two flushes at once both return once the queued operation has its receipt", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(WithAlto, "l1")
          const bundler = l1.aa.bundler!
          const account = yield* l1.aa.accounts.simple({ owner: owner(0xa18) })
          yield* l1.setBalance({ address: account.address, value: parseEther("1") })
          const hash = yield* l1.use(() =>
            bundler.client({ account }).sendUserOperation({ calls: [{ to: recipient, value: BigInt(0) }] })
          )

          yield* Effect.all([bundler.flush, bundler.flush], { concurrency: 2 })
          const receipt = yield* l1.use(() =>
            bundler.client().request({ method: "eth_getUserOperationReceipt", params: [hash] })
          )

          assert.isTrue(receipt?.success)
        }))
    }
  )

  it.live("checks validity windows against chain time, which devnet's clock moves", () =>
    Effect.gen(function*() {
      const outcome = (timeSource: "chain" | "wall") => {
        class Windowed extends Devnet.make(`alto-${timeSource}`).add({ l1: Chain.ethereum() }).enable(
          aa({
            chains: ["l1"],
            entryPoints: ["0.7"],
            accounts: ["simple"],
            bundler: alto({ timeSource }),
            paymaster: { validity: { validUntil: genesis + 3 * 86_400 } }
          })
        ) {}
        return Effect.gen(function*() {
          yield* ChainClock.advance(Windowed, "2 days")
          const l1 = yield* Devnet.chain(Windowed, "l1")
          const account = yield* l1.aa.accounts.simple({ owner: owner(0xa14) })
          return yield* l1.aa.sendUserOperation({
            account,
            calls: [{ to: recipient, value: BigInt(0) }],
            sponsor: true
          })
            .pipe(Effect.map(({ receipt }) => receipt.success), Effect.catch((error) => Effect.succeed(error.message)))
        }).pipe(Effect.provide(Devnet.layer(Windowed)))
      }
      const onChainTime = yield* outcome("chain")
      const onWallClock = yield* outcome("wall")

      assert.isTrue(onChainTime)
      assert.include(String(onWallClock), "expires")
    }).pipe(Effect.provide(services)))
})
