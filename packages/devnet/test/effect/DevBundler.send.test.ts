import { assert, describe, it, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { type Hex, parseEther } from "viem"
import {
  createBundlerClient,
  entryPoint07Abi,
  formatUserOperationRequest,
  type UserOperation
} from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import * as Chain from "devnet/effect/Chain"
import * as ChainClock from "devnet/effect/ChainClock"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import { executorKeys } from "devnet/effect/internal/bundler/executors"

import { anvilServices } from "../anvil.test-utils.ts"
import {
  aaContracts,
  deployTestAccount,
  entryPointAddress,
  signedOperation,
  simpleAccount,
  testAccountCalls,
  testAccountOperation,
  validity,
  versions
} from "./bundler/bundler.test-utils.ts"

class Local extends Devnet.make("bundler-send").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

const recipient = "0x00000000000000000000000000000000000000aa"

const send = (bundler: DevBundler.Service, op: UserOperation, version: "0.6" | "0.7" | "0.8" | "0.9") =>
  Effect.map(
    bundler.request({
      method: "eth_sendUserOperation",
      params: [formatUserOperationRequest(op), entryPointAddress(version)]
    }),
    (hash) => hash as Hex
  )

// Whether an error chain has an error of this name.
const walk = (error: unknown, name: string): boolean => {
  for (let cause = error; cause instanceof Error; cause = cause.cause) if (cause.name === name) return true
  return false
}
const keyOf = (label: number) => `0x${label.toString(16).padStart(64, "0")}` as const

// One bundler per test, between a snapshot and a revert of the chain.
const withBundler = <A, E, R>(
  options: Omit<DevBundler.Options, "rpc">,
  body: (bundler: DevBundler.Service, l1: Chain.Handle) => Effect.Effect<A, E, R>
) =>
  Effect.scoped(Effect.gen(function*() {
    const l1 = yield* Devnet.chain(Local, "l1")
    yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
    const bundler = yield* DevBundler.make({ rpc: l1, ...options })
    return yield* body(bundler, l1)
  }))

describe("DevBundler send", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("serves every deployed EntryPoint", () =>
        withBundler({}, (bundler) =>
          Effect.gen(function*() {
            assert.deepStrictEqual(bundler.entryPoints.map((entryPoint) => entryPoint.version), [...versions])
            assert.deepStrictEqual(
              yield* bundler.request({ method: "eth_supportedEntryPoints" }),
              bundler.entryPoints.map((entryPoint) => entryPoint.address)
            )
          })))

      for (const [index, version] of versions.entries()) {
        it.effect(`sends a user operation on EntryPoint v${version}, with its receipt there at once`, () =>
          withBundler({}, (bundler, l1) =>
            Effect.gen(function*() {
              const result = yield* l1.use(async (client) => {
                const account = await simpleAccount(client, version, privateKeyToAccount(keyOf(0xa100 + index)))
                await client.request({
                  method: "anvil_setBalance" as never,
                  params: [account.address, "0x8ac7230489e80000"] as never
                })
                const bundlerClient = createBundlerClient({ client, account, transport: bundler.transport })
                const hash = await bundlerClient.sendUserOperation({
                  calls: [{ to: recipient, value: parseEther("0.5") }]
                })
                const receipt = await bundlerClient.getUserOperationReceipt({ hash })
                return { receipt, balance: await client.getBalance({ address: recipient }) }
              })

              assert.isTrue(result.receipt.success)
              assert.strictEqual(result.balance, parseEther("0.5"))
            })))
      }

      it.effect("rejects a forged signature with AA24 (-32507), which viem types", () =>
        withBundler({}, (bundler, l1) =>
          Effect.gen(function*() {
            const { forged, viemError } = yield* l1.use(async (client) => {
              const account = await simpleAccount(client, "0.7", privateKeyToAccount(keyOf(0xb001)))
              const signed = await signedOperation(account, "0.7", l1.chainId, { to: recipient })
              const other = await signedOperation(
                await simpleAccount(client, "0.7", privateKeyToAccount(keyOf(0xb002))),
                "0.7",
                l1.chainId,
                { to: recipient }
              )
              const bundlerClient = createBundlerClient({ client, transport: bundler.transport })
              const viemError = await bundlerClient
                .sendUserOperation(
                  { ...signed, signature: other.signature, entryPointAddress: entryPointAddress("0.7") } as never
                )
                .then(() => undefined, (error: unknown) => error)
              return { forged: { ...signed, signature: other.signature }, viemError }
            })
            const error = yield* Effect.flip(send(bundler, forged, "0.7"))

            assert.deepInclude(error.reason, { code: -32507, reason: "AA24 signature error" })
            assert.isTrue(walk(viemError, "UserOperationSignatureError"))
          })))

      it.effect("rejects a sender that cannot pay its prefund with AA21 (-32500)", () =>
        withBundler({}, (bundler, l1) =>
          Effect.gen(function*() {
            const op = yield* l1.use(async (client) =>
              signedOperation(
                await simpleAccount(client, "0.7", privateKeyToAccount(keyOf(0xb003))),
                "0.7",
                l1.chainId,
                { to: recipient },
                {
                  maxFeePerGas: BigInt(10) ** BigInt(10),
                  maxPriorityFeePerGas: BigInt(10) ** BigInt(9)
                }
              )
            )
            const error = yield* Effect.flip(send(bundler, op, "0.7"))

            assert.strictEqual((error.reason as { readonly code?: number }).code, -32500)
            assert.include((error.reason as { readonly reason?: string }).reason, "AA21")
          })))

      it.effect("checks validity windows against chain time, and sends once the chain is inside one", () =>
        withBundler({}, (bundler, l1) =>
          Effect.gen(function*() {
            const now = (yield* l1.use((client) => client.getBlock())).timestamp
            const account = yield* l1.use((client) =>
              deployTestAccount(client, validity({ validAfter: now + BigInt(100) }))
            )
            const op = testAccountOperation(account, testAccountCalls.emitMarker(BigInt(1)))
            const early = yield* Effect.flip(send(bundler, op, "0.7"))
            yield* ChainClock.advance(Local, "200 seconds")
            const hash = yield* send(bundler, op, "0.7")

            assert.strictEqual((early.reason as { readonly code?: number }).code, -32503)
            assert.isString(hash)
          })))

      it.effect("still lets the EntryPoint reject what validation \"off\" skips", () =>
        withBundler({ validation: "off" }, (bundler, l1) =>
          Effect.gen(function*() {
            const now = (yield* l1.use((client) => client.getBlock())).timestamp
            const account = yield* l1.use((client) =>
              deployTestAccount(client, validity({ validUntil: now - BigInt(1) }))
            )
            const error = yield* Effect.flip(
              send(bundler, testAccountOperation(account, testAccountCalls.emitMarker(BigInt(1))), "0.7")
            )

            assert.strictEqual((error.reason as { readonly code?: number }).code, -32503)
          })))

      it.effect("sends 20 senders' ops at once through one executor", () =>
        withBundler({}, (bundler, l1) =>
          Effect.gen(function*() {
            const ops = yield* l1.use((client) =>
              Promise.all(Array.from({ length: 20 }, async (_, index) => {
                const account = await simpleAccount(client, "0.7", privateKeyToAccount(keyOf(0xc000 + index)))
                await client.request({
                  method: "anvil_setBalance" as never,
                  params: [account.address, "0xde0b6b3a7640000"] as never
                })
                return signedOperation(account, "0.7", l1.chainId, { to: recipient, value: BigInt(1) })
              }))
            )
            const hashes = yield* Effect.forEach(ops, (op) => send(bundler, op, "0.7"), { concurrency: "unbounded" })

            assert.strictEqual(new Set(hashes).size, 20)
            assert.strictEqual(yield* l1.use((client) => client.getBalance({ address: recipient })), BigInt(20))
          })))

      it.effect("lands one sender's sequential ops in order", () =>
        withBundler({}, (bundler, l1) =>
          Effect.gen(function*() {
            const account = yield* l1.use((client) => deployTestAccount(client))
            for (let nonce = 0; nonce < 5; nonce++) {
              yield* send(
                bundler,
                testAccountOperation(account, testAccountCalls.emitMarker(BigInt(nonce)), { nonce: BigInt(nonce) }),
                "0.7"
              )
            }
            const nonce = yield* l1.use((client) =>
              client.readContract({
                address: entryPointAddress("0.7"),
                abi: entryPoint07Abi,
                functionName: "getNonce",
                args: [account, BigInt(0)]
              })
            )

            assert.strictEqual(nonce, BigInt(5))
          })))

      it.effect("tops up a drained executor without a transaction", () =>
        withBundler({}, (bundler, l1) =>
          Effect.gen(function*() {
            const executor = executorKeys("0.7", 1)[0]!.address
            yield* l1.setBalance({ address: executor, value: BigInt(0) })
            const account = yield* l1.use((client) => deployTestAccount(client))
            yield* send(bundler, testAccountOperation(account, testAccountCalls.emitMarker(BigInt(1))), "0.7")

            assert.isAbove(Number(yield* l1.use((client) => client.getBalance({ address: executor }))), 10 ** 18)
          })))
    }
  )

  it.live("refuses immediate bundling on a chain that does not mine", () =>
    Effect.gen(function*() {
      class Manual extends Devnet.make("bundler-manual-mining").add({
        l1: Chain.ethereum({ anvil: { mining: { mode: "manual" } } })
      }) {}
      const error = yield* Effect.scoped(Effect.gen(function*() {
        const context = yield* Layer.build(Devnet.layer(Manual))
        const l1 = yield* Effect.provideContext(Devnet.chain(Manual, "l1"), context)
        return yield* Effect.flip(DevBundler.make({ rpc: l1, entryPoints: [] }))
      })).pipe(Effect.provide(anvilServices))

      assert.strictEqual(error.reason._tag, "Unsupported")
    }))
})
