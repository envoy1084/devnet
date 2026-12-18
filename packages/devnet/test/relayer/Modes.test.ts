import { assert, describe, layer } from "@effect/vitest"
import * as Devnet from "devnet/effect/Devnet"
import { opDeposits, relayer } from "devnet/modules/relayer"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { parseEther } from "viem"
import { getL2TransactionHashes } from "viem/op-stack"

import { anvilServices } from "../anvil.test-utils.ts"
import { chains, deposit, op } from "./relayer.test-utils.ts"

class WithModes extends Devnet.make("relayer-modes").add(chains).enable(
  relayer({ routes: [opDeposits({ from: "l1", to: "op" })] })
) {}

const portal = op.l2[901].l1Contracts.portal
const recipient = "0x00000000000000000000000000000000000c0de1"

describe("relayer modes", () => {
  layer(Layer.provideMerge(Devnet.layer(WithModes), anvilServices), {
    timeout: "60 seconds",
    excludeTestServices: true
  })(
    (it) => {
      it.effect("in manual mode delivers nothing until flush", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithModes)
          assert.strictEqual(yield* devnet.relayer.mode, "manual")
          const receipt = yield* deposit(devnet.l1, portal, { to: recipient, value: BigInt(1) })
          const [scanned] = yield* devnet.relayer.scan()
          assert.strictEqual(scanned?.status, "pending")
          assert.strictEqual(scanned?.id, getL2TransactionHashes(receipt)[0])
          const [delivery] = yield* devnet.relayer.flush()
          assert.strictEqual(delivery?.destinationTransactionHash, scanned?.id)
          assert.lengthOf(yield* devnet.relayer.flush(), 0)

          const error = yield* Effect.flip(devnet.relayer.drop(scanned!))
          assert.deepInclude(error.reason, { _tag: "RelayFailed", phase: "deliver", messageId: scanned!.id })
          assert.lengthOf(yield* devnet.relayer.messages({ id: scanned!.id, status: "delivered" }), 1)
        }))

      it.effect("in auto mode delivers on the next source block, and waitFor resolves from the events", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithModes)
          yield* devnet.relayer.setMode("auto")
          const receipt = yield* deposit(devnet.l1, portal, { to: recipient, value: BigInt(2) })
          const id = getL2TransactionHashes(receipt)[0]!
          const message = yield* devnet.relayer.waitFor({ id, status: "delivered" }, { timeout: "10 seconds" })
          assert.strictEqual(message.status, "delivered")
          yield* devnet.relayer.setMode("manual")
        }))

      it.effect("in delayed mode delivers only once the clock has moved", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithModes)
          yield* devnet.relayer.setMode({ delayed: { seconds: 60 } })
          yield* deposit(devnet.l1, portal, { to: recipient, value: BigInt(3) })
          assert.lengthOf(yield* devnet.relayer.flush(), 0)
          assert.lengthOf(yield* devnet.relayer.pending(), 1)
          yield* devnet.clock.advance("60 seconds")
          assert.lengthOf(yield* devnet.relayer.flush(), 1)
          yield* devnet.relayer.setMode("manual")
        }))

      it.effect("never delivers a dropped message", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithModes)
          const before = yield* devnet.op.use((client) => client.getBalance({ address: recipient }))
          yield* deposit(devnet.l1, portal, { to: recipient, value: parseEther("1") })
          const [message] = yield* devnet.relayer.scan()
          yield* devnet.relayer.drop(message!, { reason: "censored" })
          const dropped = yield* devnet.relayer.waitFor({ id: message!.id, status: "dropped" }, { timeout: "1 second" })
          assert.strictEqual(dropped.status, "dropped")
          yield* devnet.relayer.drop(dropped.id)
          const error = yield* Effect.flip(devnet.relayer.deliver(message!))
          assert.deepInclude(error.reason, { _tag: "RelayFailed", phase: "deliver", messageId: dropped.id })
          assert.lengthOf(yield* devnet.relayer.messages({ id: dropped.id, status: "dropped" }), 1)
          assert.lengthOf(yield* devnet.relayer.flush(), 0)
          assert.strictEqual(yield* devnet.op.use((client) => client.getBalance({ address: recipient })), before)
        }))
    }
  )
})
