import { devnetTest } from "devnet/vitest"

import Fixture from "../../devnet.ts"
import { write } from "../../write.ts"

const test = devnetTest(Fixture)

// The expiry is the behaviour under test: the pending call must end with the test.
// oxlint-disable-next-line landmines/no-flake-masking
test("times out while a devnet call waits", { timeout: 500 }, async ({ l1, onTestFinished }) => {
  const pending = l1.use((client) => client.waitForTransactionReceipt({ hash: `0x${"ab".repeat(32)}` }))
  onTestFinished(async () => {
    write({ test: "aborted", outcome: await pending.then(() => "resolved", (error: Error) => error.message) })
  })
  await pending
})

test("runs the next test unaborted", async ({ l1 }) => {
  write({ test: "next", block: await l1.use((client) => client.getBlockNumber()) })
})
