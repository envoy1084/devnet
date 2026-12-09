// test/isolation.test.ts
import { devnetTest } from "devnet/vitest"
import { parseEther } from "viem"
import { expect } from "vitest"

import Local from "./devnet.ts"

const test = devnetTest(Local)
const treasury = "0x000000000000000000000000000000000000dEaD"

// #region isolation
test("writes a balance and moves the clock", async ({ devnet, l1 }) => {
  await l1.setBalance({ address: treasury, value: parseEther("5") })
  await devnet.clock.advance("30 days")

  expect(await l1.client.getBalance({ address: treasury })).toBe(parseEther("5"))
})

test("starts from the baseline again", async ({ devnet, l1 }) => {
  const baseline = await l1.client.getBlock()

  expect(await l1.client.getBalance({ address: treasury })).toBe(0n)
  expect(await devnet.clock.now()).toBe(baseline.timestamp)
  expect(baseline.number).toBe(0n)
})
// #endregion

const seen = new Set<string>()

test.for([1, 2, 3])("gives test %i an account of its own", async (_, { l1, account }) => {
  expect(seen.has(account.address)).toBe(false)
  seen.add(account.address)

  expect(await l1.client.getTransactionCount({ address: account.address })).toBe(0)
  expect(await l1.client.getBalance({ address: account.address })).toBeGreaterThan(0n)
})
