// test/timeLock.test.ts
import { anyValue, revertWithCustomErrorWithArgs } from "devnet/assert"
import { devnetTest } from "devnet/vitest"
import { expect } from "vitest"

import { TimeLock } from "../src/contracts.ts"
import Local from "./devnet.ts"

const test = devnetTest(Local)

// #region revert
test("reverts with Locked until the unlock time", async ({ devnet, l1 }) => {
  const unlockAt = (await devnet.clock.now()) + 86_400n
  const timeLock = await l1.deploy({ artifact: TimeLock, args: [unlockAt] })

  await revertWithCustomErrorWithArgs(l1.client, timeLock.contract.read.check(), timeLock, "Locked", [
    anyValue,
    unlockAt
  ])

  const now = await devnet.clock.advance("1 day")
  expect(await timeLock.contract.read.check()).toBe(now)
})
// #endregion
