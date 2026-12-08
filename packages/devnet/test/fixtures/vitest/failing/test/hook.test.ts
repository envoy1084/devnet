import { devnetTest } from "devnet/vitest"
import { afterEach } from "vitest"

import Fixture from "../../devnet.ts"

const test = devnetTest(Fixture)

afterEach(() => {
  throw new Error("afterEach failure")
})

test("fails after its body", async ({ l1 }) => {
  await l1.client.getBlockNumber()
})
