import { devnetTest } from "devnet/vitest"

import Fixture from "../../devnet.ts"
import { write } from "../../write.ts"

const test = devnetTest(Fixture, { isolation: "none" })
const kept = "0x00000000000000000000000000000000000016a2"

test("keeps a write", async ({ l1 }) => {
  await l1.setBalance({ address: kept, value: 7n })
})

test("sees it in the next test", async ({ l1 }) => {
  write({ test: "none", kept: await l1.client.getBalance({ address: kept }) })
  await l1.setBalance({ address: kept, value: 0n })
})
