// test/counter.test.ts
import { emitWithArgs } from "devnet/assert"
import { devnetTest } from "devnet/vitest"
import { expect } from "vitest"

import { Counter } from "../src/contracts.ts"
import Local from "./devnet.ts"

const test = devnetTest(Local)

// #region test
test("increments from the test's own account", async ({ l1, account }) => {
  const counter = await l1.deploy({ artifact: Counter, args: [41n], account })

  const increment = l1.client.writeContract({
    address: counter.address,
    abi: Counter.abi,
    functionName: "increment",
    account
  })
  await emitWithArgs(l1.client, increment, counter, "Incremented", { by: account.address, count: 42n })

  expect(await counter.contract.read.count()).toBe(42n)
})
// #endregion
