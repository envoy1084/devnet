import { assert, describe, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { type Address, encodeFunctionData } from "viem"

import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { safe as safeContracts } from "devnet/modules/safe"

import { anvilServices } from "../anvil.test-utils.ts"

class Local extends Devnet.make("safe-wallet").add({ l1: Chain.ethereum(), bare: Chain.ethereum() }).enable(
  safeContracts({ chains: ["l1"] })
) {}

const carol: Address = "0x00000000000000000000000000000000000ca201"
const dave: Address = "0x0000000000000000000000000000000000000da7"

const l1Chain = Devnet.chain(Local, "l1")

// Runs `body` on the l1 chain between a snapshot and a revert.
const isolated = <A, E, R>(body: (l1: Effect.Success<typeof l1Chain>) => Effect.Effect<A, E, R>) =>
  Effect.scoped(Effect.gen(function*() {
    const l1 = yield* l1Chain
    yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
    return yield* body(l1)
  }))

describe("createSafeWallet", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("keeps a bundle pending until the second owner confirms, then executes it", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            // accounts[2]'s address sorts before accounts[1]'s, so execution needs the signatures sorted.
            const [alice, bob] = [l1.accounts[1]!, l1.accounts[2]!]
            const safe = yield* l1.safeWallet({ owners: [alice, bob], threshold: 2, autoExecute: true })
            yield* l1.setBalance({ address: safe.address, value: BigInt(10) })

            const { id } = yield* safe.use((client) =>
              client.sendCalls({ calls: [{ to: carol, value: BigInt(1) }, { to: dave, value: BigInt(2) }] })
            )
            const before = yield* safe.use((client) => client.getCallsStatus({ id }))
            const pending = safe.pending
            const [status] = yield* Effect.all([
              safe.use((client) => client.waitForCallsStatus({ id })),
              safe.confirm(id as `0x${string}`, bob.address)
            ], { concurrency: "unbounded" })
            const balances = yield* l1.use((client) =>
              Promise.all([client.getBalance({ address: carol }), client.getBalance({ address: dave })])
            )

            assert.strictEqual(before.statusCode, 100)
            assert.deepStrictEqual(pending.map((proposal) => [proposal.safeTxHash, proposal.confirmations]), [
              [id as `0x${string}`, [alice.address]]
            ])
            assert.strictEqual(status.status, "success")
            assert.strictEqual(status.receipts?.length, 1)
            assert.deepStrictEqual(balances, [BigInt(1), BigInt(2)])
            assert.deepStrictEqual(safe.pending, [])
          })
        ))

      it.effect("answers eth_sendTransaction with a safeTxHash and executes proposals in nonce order", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const [alice, bob] = [l1.accounts[1]!, l1.accounts[2]!]
            const safe = yield* l1.safeWallet({ owners: [alice, bob], threshold: 2, version: "1.3.0" })
            yield* l1.setBalance({ address: safe.address, value: BigInt(10) })

            const first = yield* safe.use((client) => client.sendTransaction({ to: carol, value: BigInt(1) }))
            const second = yield* safe.use((client) => client.sendTransaction({ to: dave, value: BigInt(2) }))
            const unconfirmed = yield* Effect.flip(safe.execute(first))
            yield* safe.confirm(first, bob.address)
            yield* safe.confirm(second, bob.address)
            const outOfOrder = yield* Effect.flip(safe.execute(second))
            const executed = [yield* safe.execute(first), yield* safe.execute(second)]

            assert.deepStrictEqual(executed.map((proposal) => [proposal.safeTxHash, proposal.nonce, proposal.status]), [
              [first, BigInt(0), "success"],
              [second, BigInt(1), "success"]
            ])
            assert.deepInclude(unconfirmed.reason, { _tag: "ViemFailed", errorName: "DevnetActionError" })
            assert.deepInclude(outOfOrder.reason, { _tag: "ViemFailed", errorName: "DevnetActionError" })
            assert.strictEqual(yield* l1.use((client) => client.getBalance({ address: safe.address })), BigInt(7))
          })
        ))

      it.effect("reports a mined execution whose call failed as status 500", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const multiSend = l1.safe["1.4.1"].multiSend
            const safe = yield* l1.safeWallet({
              owners: [l1.accounts[1]!],
              autoExecute: true,
              safeTxGas: BigInt(100_000)
            })

            // MultiSend refuses a plain call: it only runs through a delegate call.
            const { id } = yield* safe.use((client) =>
              client.sendCalls({
                calls: [{
                  to: multiSend.address,
                  data: encodeFunctionData({ abi: multiSend.abi, functionName: "multiSend", args: ["0x"] })
                }]
              })
            )
            const status = yield* safe.use((client) => client.getCallsStatus({ id }))

            assert.strictEqual(status.statusCode, 500)
            assert.strictEqual(status.receipts?.[0]?.status, "success")
          })
        ))

      it.effect("fails on a chain without the Safe contracts", () =>
        Effect.gen(function*() {
          const bare = yield* Devnet.chain(Local, "bare")

          const error = yield* Effect.flip(bare.safeWallet({ owners: [bare.accounts[1]!] }))

          assert.deepInclude(error.reason, { _tag: "ViemFailed", errorName: "DevnetActionError" })
          assert.include(
            (error.reason as { readonly cause?: Error }).cause?.message,
            `Add safe({ chains: [...], versions: ["1.4.1"] }) from devnet/modules/safe to the devnet.`
          )
        }))
    }
  )
})
