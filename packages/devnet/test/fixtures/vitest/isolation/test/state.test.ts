import { devnetTest } from "devnet/vitest"

import Fixture from "../../devnet.ts"
import { holder, write } from "../../write.ts"

const test = devnetTest(Fixture)

test("writes", async ({ l1, account }) => {
  await l1.setBalance({ address: holder, value: 5n })
  write({
    test: "writes",
    account: account.address,
    funded: await l1.client.getBalance({ address: account.address }),
    block: await l1.client.getBlockNumber()
  })
})

test("reads", async ({ l1, account }) => {
  write({ test: "reads", account: account.address, holder: await l1.client.getBalance({ address: holder }) })
})

test.concurrent("concurrent one", async ({ l1 }) => {
  await l1.client.getBlockNumber()
})

test.concurrent("concurrent two", async ({ l1 }) => {
  await l1.client.getBlockNumber()
})

test("nests isolate and reset inside a slot", async ({ devnet, l1 }) => {
  {
    await using _inner = await devnet.isolate()
    await l1.setBalance({ address: holder, value: 8n })
  }
  const afterInner = await l1.client.getBalance({ address: holder })
  await l1.setBalance({ address: holder, value: 9n })
  await devnet.reset()
  write({ test: "nested", afterInner, afterReset: await l1.client.getBalance({ address: holder }) })
})

test("snapshots and reverts one chain inside a slot", async ({ l1 }) => {
  const snapshot = await l1.snapshot()
  await l1.setBalance({ address: holder, value: 6n })
  await l1.revert(snapshot)
  write({ test: "chain", reverted: await l1.client.getBalance({ address: holder }) })
})
