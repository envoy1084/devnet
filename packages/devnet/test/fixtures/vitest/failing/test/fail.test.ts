import { devnetTest } from "devnet/vitest"
import { encodeFunctionData } from "viem"

import { errorsAbi, errorsBytecode } from "../../../contracts/errors.ts"
import Fixture from "../../devnet.ts"

const test = devnetTest(Fixture)

test("reverts with a custom error", async ({ l1 }) => {
  const errors = await l1.deploy({ artifact: { abi: errorsAbi, bytecode: errorsBytecode }, label: "Errors" })
  await l1.send({
    to: errors.address,
    data: encodeFunctionData({ abi: errorsAbi, functionName: "custom", args: [3n, 4n] })
  })
})

test("passes", async ({ l1 }) => {
  await l1.client.getBlockNumber()
})

test("throws a plain error", () => {
  throw new Error("plain failure")
})

test.for([1])("fails in a .for body %i", (_, { l1 }) => {
  throw new Error(`for body on ${l1.name}`)
})

// The expiry is the behaviour under test: a timed-out test gets the report too.
// oxlint-disable-next-line landmines/no-flake-masking
test("times out while a devnet call waits", { timeout: 200 }, async ({ l1 }) => {
  await l1.client.getBlockNumber()
  await l1.use((client) => client.waitForTransactionReceipt({ hash: `0x${"ab".repeat(32)}` }))
})
