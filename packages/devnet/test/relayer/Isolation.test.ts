import { assert, describe, layer } from "@effect/vitest"
import * as Devnet from "devnet/effect/Devnet"
import { opDeposits, relayer } from "devnet/modules/relayer"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import { anvilServices } from "../anvil.test-utils.ts"
import { chains, deposit, op } from "./relayer.test-utils.ts"

class WithIsolation extends Devnet.make("relayer-isolation").add(chains).enable(
  relayer({ routes: [opDeposits({ from: "l1", to: "op" })] })
) {}

const portal = op.l2[901].l1Contracts.portal
const recipient = "0x00000000000000000000000000000000000c0de2"

describe("relayer isolation", () => {
  layer(Layer.provideMerge(Devnet.layer(WithIsolation), anvilServices), {
    timeout: "60 seconds",
    excludeTestServices: true
  })(
    (it) => {
      it.effect("reverts its messages and cursors with the chains", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithIsolation)
          yield* deposit(devnet.l1, portal, { to: recipient, value: BigInt(5) })
          const [observed] = yield* devnet.relayer.scan()
          const snapshot = yield* devnet.snapshot
          const [delivery] = yield* devnet.relayer.flush()
          assert.strictEqual(delivery?.message.id, observed?.id)
          const balance = yield* devnet.op.use((client) => client.getBalance({ address: recipient }))

          yield* devnet.revert(snapshot)
          const [again] = yield* devnet.relayer.messages({ id: observed!.id })
          assert.strictEqual(again?.status, "pending")
          assert.strictEqual(
            yield* devnet.op.use((client) => client.getBalance({ address: recipient })),
            balance - BigInt(5)
          )
          // The cursor came back too: the log is not observed twice, and the same message is delivered again.
          const [redelivery] = yield* devnet.relayer.flush()
          assert.strictEqual(redelivery?.destinationTransactionHash, delivery?.destinationTransactionHash)
          assert.lengthOf(yield* devnet.relayer.messages({ id: observed!.id }), 1)
        }))

      it.effect("comes back to the baseline on reset", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithIsolation)
          yield* deposit(devnet.l1, portal, { to: recipient, value: BigInt(6) })
          yield* devnet.relayer.flush()
          yield* devnet.reset
          assert.lengthOf(yield* devnet.relayer.messages(), 0)
          assert.lengthOf(yield* devnet.relayer.flush(), 0)
        }))

      it.effect("in auto mode delivers a message once across a revert", () =>
        Effect.gen(function*() {
          const devnet = yield* Devnet.tag(WithIsolation)
          yield* devnet.relayer.setMode("auto")
          const snapshot = yield* devnet.snapshot
          yield* deposit(devnet.l1, portal, { to: recipient, value: BigInt(7) })
          const delivered = yield* devnet.relayer.waitFor({ status: "delivered" }, { timeout: "10 seconds" })
          yield* devnet.revert(snapshot)
          assert.deepStrictEqual(yield* devnet.relayer.messages({ id: delivered.id }), [])
          yield* devnet.relayer.setMode("manual")
          assert.lengthOf(yield* devnet.relayer.flush(), 0)
        }))
    }
  )
})
