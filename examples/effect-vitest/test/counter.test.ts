// test/counter.test.ts
import { assert } from "@effect/vitest"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import { Effect } from "effect"
import { encodeFunctionData } from "viem"

import { Counter } from "../src/contracts.ts"
import Local from "./devnet.ts"

// #region layer
DevnetTest.layer(Local)("counter", (it) => {
  // A snapshot before each test, a revert after it, and a fresh funded `TestAccount`.
  it.layer(DevnetTest.isolated(Local), { buildPerTest: true })((it) => {
    it.effect("deploys and increments from the test's account", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Local, "l1")
        const account = yield* DevnetTest.TestAccount

        const counter = yield* l1.deploy({ artifact: Counter, args: [41n], account })
        yield* l1.send({
          account,
          to: counter.address,
          data: encodeFunctionData({ abi: Counter.abi, functionName: "increment" })
        })
        const count = yield* l1.use((client) =>
          client.readContract({ address: counter.address, abi: Counter.abi, functionName: "count" })
        )

        assert.strictEqual(count, 42n)
      }))
  })
})
// #endregion
