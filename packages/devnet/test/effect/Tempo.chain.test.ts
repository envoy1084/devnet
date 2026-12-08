import { assert, describe, it, layer } from "@effect/vitest"
import * as AnvilOptions from "devnet/effect/AnvilOptions"
import * as Chain from "devnet/effect/Chain"
import * as ChainClock from "devnet/effect/ChainClock"
import * as Devnet from "devnet/effect/Devnet"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import type { Client } from "viem"

import { anvilServices } from "../anvil.test-utils.ts"

const pathUsd = "0x20c0000000000000000000000000000000000000"
const alphaUsd = "0x20c0000000000000000000000000000000000001"
const recipient = "0x00000000000000000000000000000000000000aa"

class Local extends Devnet.make("tempo-chain").add({
  pay: Chain.tempo({ feeToken: alphaUsd, anvil: { tempo: { feePayer: { account: 3 } } } }),
  old: Chain.tempo({ hardfork: "T2" }),
  op: Chain.opStack({ parent: "l1" }),
  l1: Chain.ethereum()
}) {}

const precompiles = (client: Client) =>
  client.request({ method: "eth_config" as never }).then((config) =>
    Object.keys((config as { readonly current: { readonly precompiles: Record<string, string> } }).current.precompiles)
  )

describe("Tempo chains", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("pins \"mainnet\" to T14 and gives viem the hardfork and fee token", () =>
        Effect.gen(function*() {
          const pay = yield* Devnet.chain(Local, "pay")
          const info = yield* pay.use((client) => client.request({ method: "anvil_nodeInfo" as never }))
          const [latest, early] = yield* Effect.all([
            pay.use(precompiles),
            Effect.flatMap(Devnet.chain(Local, "old"), (old) => old.use(precompiles))
          ])

          assert.strictEqual((info as { readonly hardFork: string }).hardFork, "T14")
          assert.strictEqual(pay.hardfork.toLowerCase(), "tempo:t14")
          assert.strictEqual((pay.chain as { readonly hardfork?: string }).hardfork, "t14")
          assert.strictEqual((pay.chain as { readonly feeToken?: string }).feeToken, alphaUsd)
          assert.include(latest, "AddressRegistry")
          assert.notInclude(early, "AddressRegistry")
        }))

      it.effect("has anvil sponsor with the dev account named by index, on chain time", () =>
        Effect.gen(function*() {
          const pay = yield* Devnet.chain(Local, "pay")
          // The chain's clock is not the wall clock: an expiring nonce dated by the wall clock would be refused.
          const receipt = yield* pay.use((client) =>
            (client as unknown as {
              token: {
                transferSync: (parameters: unknown) => Promise<{ readonly receipt: { readonly feePayer?: string } }>
              }
            }).token.transferSync({ token: pathUsd, to: recipient, amount: BigInt(1), feePayer: true })
          )

          assert.strictEqual(receipt.receipt.feePayer?.toLowerCase(), pay.accounts[3]!.address.toLowerCase())
        }))

      it.effect("sends a Tempo transaction through send, paid in the chain's fee token", () =>
        Effect.gen(function*() {
          const pay = yield* Devnet.chain(Local, "pay")
          const { receipt } = yield* pay.send({ to: recipient, value: BigInt(0) })

          assert.strictEqual(receipt.status, "success")
          assert.strictEqual(receipt.type as string, "0x76")
          assert.strictEqual((receipt as { readonly feeToken?: string }).feeToken?.toLowerCase(), alphaUsd)
        }))

      it.effect("moves the clock on a Tempo chain like any other", () =>
        Effect.gen(function*() {
          const pay = yield* Devnet.chain(Local, "pay")
          const before = (yield* pay.use((client) => client.getBlock())).timestamp
          yield* ChainClock.advance(Local, "1 hour")
          const after = (yield* pay.use((client) => client.getBlock())).timestamp

          assert.isAtLeast(Number(after - before), 3600)
        }))

      it.effect("gives OP Stack clients viem's L2 actions, and Tempo clients viem's Tempo actions", () =>
        Effect.gen(function*() {
          const op = yield* Devnet.chain(Local, "op")
          const pay = yield* Devnet.chain(Local, "pay")
          const l1 = yield* Devnet.chain(Local, "l1")

          assert.isFunction((op.client as unknown as { estimateL1Fee?: unknown }).estimateL1Fee)
          assert.isDefined((pay.client as unknown as { fee?: unknown }).fee)
          assert.isDefined((pay.client.devnet as { tempo?: unknown }).tempo)
          assert.isUndefined((l1.client.devnet as { tempo?: unknown }).tempo)
        }))
    }
  )

  it("refuses a fee payer anvil holds no key for, before anything starts", () => {
    const problems = [
      AnvilOptions.validate({ network: "tempo", tempo: { feePayer: { account: 99 } } }),
      AnvilOptions.validate({ network: "tempo", tempo: { feePayer: "0x00000000000000000000000000000000000000bb" } }),
      AnvilOptions.validate({ network: "tempo", tempo: { epochLength: 0 } }),
      AnvilOptions.validate({ network: "tempo", tempo: { consensusSeed: `0x${"ab".repeat(31)}` } })
    ]
    const accepted = AnvilOptions.validate({
      network: "tempo",
      tempo: { feePayer: "0x90F79bf6EB2c4f870365E785982E1f101E93b906" }
    })

    assert.deepStrictEqual(
      problems.map((result) => Result.isFailure(result) && (result.failure.reason as { path?: string }).path),
      ["anvil.tempo.feePayer", "anvil.tempo.feePayer", "anvil.tempo.epochLength", "anvil.tempo.consensusSeed"]
    )
    assert.isTrue(Result.isSuccess(accepted))
  })
})
