// e2e/send.spec.ts
import { expect } from "@playwright/test"
import { devnetTest } from "devnet/playwright"
import { parseEther } from "viem"

import config from "../devnet.config.ts"

const test = devnetTest(config)
const recipient = "0x000000000000000000000000000000000000dEaD"

// #region spec
test("connects the injected wallet and sends a transaction", async ({ page, wallet, devnet }) => {
  await page.goto("/")
  await page.getByRole("button", { name: "Connect" }).click()
  await expect(page.locator("#account")).toHaveText(wallet.account.address)

  await page.getByRole("button", { name: "Send" }).click()
  await expect(page.locator("#status")).toHaveText("mined: success")

  expect(await devnet.l1.client.getBalance({ address: recipient })).toBe(parseEther("0.01"))
})
// #endregion

test("starts each test from the baseline", async ({ devnet }) => {
  expect(await devnet.l1.client.getBalance({ address: recipient })).toBe(0n)
})
