import { devnetTest } from "devnet/vitest"

import Fixture from "../../devnet.ts"

const test = devnetTest(Fixture, { attachments: "never" })

test("fails without a report", async ({ l1 }) => {
  await l1.client.getBlockNumber()
  throw new Error("no report")
})
