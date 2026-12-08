import type { Page } from "@playwright/test"

import { expect, test } from "./test.ts"

const shown = async (page: Page) => {
  await page.getByRole("button", { name: "Show time" }).click()
  return Number(await page.locator("#now").textContent())
}

test("the browser clock follows chain time", async ({ devnet, page }) => {
  await page.goto("/")
  const start = await devnet.clock.now()
  await expect.poll(() => shown(page)).toBeGreaterThanOrEqual(Number(start))
  expect(Math.abs((await shown(page)) - Number(start))).toBeLessThanOrEqual(2)

  const snapshot = await devnet.snapshot()
  await page.getByRole("button", { name: "Start timer" }).click()
  await expect(page.locator("#timer")).toHaveText("started")
  const advanced = await devnet.clock.advance("1 day")
  await expect(page.locator("#timer")).toHaveText("fired")
  expect(Math.abs((await shown(page)) - Number(advanced))).toBeLessThanOrEqual(2)

  await devnet.revert(snapshot)
  const reverted = await devnet.clock.now()
  expect(Math.abs((await shown(page)) - Number(reverted))).toBeLessThanOrEqual(2)
})
