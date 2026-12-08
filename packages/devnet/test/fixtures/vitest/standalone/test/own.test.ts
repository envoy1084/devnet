import { devnetTest } from "devnet/vitest"
import { inject } from "vitest"

import Fixture from "../../devnet.ts"
import { holder, write } from "../../write.ts"

const test = devnetTest(Fixture)

test("starts a devnet in the worker", async ({ l1 }) => {
  await l1.setBalance({ address: holder, value: 9n })
  write({ test: "standalone", descriptor: inject("devnet:descriptor") ?? null })
})

test("still isolates", async ({ l1 }) => {
  write({ test: "standalone-isolated", holder: await l1.client.getBalance({ address: holder }) })
})
