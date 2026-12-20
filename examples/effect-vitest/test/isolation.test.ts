// test/isolation.test.ts
import { assert } from "@effect/vitest"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import { Effect } from "effect"
import { parseEther } from "viem"

import Local from "./devnet.ts"

const treasury = "0x000000000000000000000000000000000000dEaD"

// `isolate: true` reverts each test's writes; without it, the block's tests share the devnet's state.
DevnetTest.layer(Local, { isolate: true })("isolation", (it) => {
  it.effect("writes a balance", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Local, "l1")
      yield* l1.setBalance({ address: treasury, value: parseEther("5") })

      assert.strictEqual(yield* l1.use((client) => client.getBalance({ address: treasury })), parseEther("5"))
    }))

  it.effect("starts from the baseline again", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Local, "l1")

      assert.strictEqual(yield* l1.use((client) => client.getBalance({ address: treasury })), 0n)
    }))
})
