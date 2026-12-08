import { devnetTest } from "devnet/vitest"
import { inject } from "vitest"

import Fixture from "../../devnet.ts"
import { holder, write } from "../../write.ts"

const test = devnetTest(Fixture)

test("writes", async ({ l1, account }) => {
  await l1.setBalance({ address: holder, value: 5n })
  write({
    test: "writes",
    poolId: process.env.VITEST_POOL_ID,
    rpcUrl: l1.rpcUrl,
    upUrl: inject("devnet:attached").manifest.chains.l1!.rpcUrl,
    funded: await l1.client.getBalance({ address: account.address })
  })
})

test("reads", async ({ l1 }) => {
  write({ test: "reads", holder: await l1.client.getBalance({ address: holder }) })
})

test("snapshots and reverts the chains", async ({ devnet, l1 }) => {
  const snapshot = await l1.snapshot()
  await l1.setBalance({ address: holder, value: 6n })
  await l1.revert(snapshot)
  const chainReverted = await l1.client.getBalance({ address: holder })
  await l1.setBalance({ address: holder, value: 7n })
  await devnet.reset()
  write({ test: "snapshots", chainReverted, reset: await l1.client.getBalance({ address: holder }) })
})
