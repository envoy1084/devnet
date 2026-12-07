import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { iterate } from "devnet/promise/internal/iterate"
import type { FacadeState } from "devnet/promise/internal/runtime"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"

const single = defineDevnet({ id: "logs", chains: { l1: ethereum() } })

// Only `closed` matters to `iterate`.
const facadeState = (): FacadeState => ({ closed: Deferred.makeUnsafe<void>() }) as unknown as FacadeState

describe("iterators", () => {
  it("devnet.logs follows a chain's lines as the node prints them", async () => {
    await using devnet = await createDevnet(single, { handleSignals: false })
    const lines = devnet.logs({ chain: "l1" })[Symbol.asyncIterator]()
    await devnet.l1.client.getBalance({ address: devnet.accounts[0]!.address })

    let found = false
    while (!found) {
      const next = await lines.next()
      assert.isFalse(next.done)
      found = next.value.line.includes("eth_getBalance")
    }
    await lines.return?.()
    assert.isTrue(found)
  })

  it("a loop running when the devnet stops ends", async () => {
    const devnet = await createDevnet(single, { handleSignals: false })
    const loop = (async () => {
      let count = 0
      for await (const _ of devnet.l1.logs()) count++
      return count
    })()
    await devnet.l1.mine()
    await devnet.stop()

    assert.isAbove(await loop, 0)
  })

  it("break runs the stream's finalizers", async () => {
    let finalized = false
    const stream = Stream.make(1, 2, 3).pipe(Stream.ensuring(Effect.sync(() => (finalized = true))))

    for await (const value of iterate(facadeState(), stream)) {
      assert.strictEqual(value, 1)
      break
    }

    assert.isTrue(finalized)
  })

  it("an aborted signal rejects the pending next() with its reason", async () => {
    const controller = new AbortController()
    const reason = new Error("stop reading")
    const lines = iterate(facadeState(), Stream.never, { signal: controller.signal })[Symbol.asyncIterator]()
    const pending = lines.next()
    controller.abort(reason)

    assert.strictEqual(await pending.then(() => "resolved", (error: unknown) => error), reason)
  })
})
