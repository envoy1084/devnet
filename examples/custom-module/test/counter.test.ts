// test/counter.test.ts
import { devnetTest } from "devnet/vitest"
import { expect } from "vitest"

import Local from "../devnet.config.ts"

const test = devnetTest(Local)

// #region outputs
test("the module's contract is deployed before the tests start", async ({ l1 }) => {
  const { address } = l1.counter.counter // the data setup returned

  expect(await l1.client.getCode({ address })).toBeDefined()
  expect(await l1.counter.count()).toBe(41n) // a helper from expose
  expect(l1.contracts.Counter.address).toBe(address) // every labelled contract
})
// #endregion

test("writes to the module's contract are reverted after each test", async ({ l1, account }) => {
  const { address, abi } = l1.contracts.Counter
  const hash = await l1.client.writeContract({ address, abi, functionName: "increment", account })
  await l1.client.waitForTransactionReceipt({ hash })

  expect(await l1.counter.count()).toBe(42n)
})

test("starts from the module's state again", async ({ l1 }) => {
  expect(await l1.counter.count()).toBe(41n)
})
