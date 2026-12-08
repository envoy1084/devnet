import { verifyMessage } from "viem"

import { expect, test } from "./test.ts"

test("the app connects through wagmi's injected connector and sends a mined transaction", async ({ page, wallet }) => {
  await page.goto("/")
  await expect(page.locator("#connectors")).toContainText("Devnet")
  await page.getByRole("button", { name: "Connect" }).click()
  await expect(page.locator("#account")).toHaveText(wallet.account.address)

  await page.getByRole("button", { name: "Send" }).click()
  await expect(page.locator("#tx-status")).toHaveText("mined: success")

  await page.getByRole("button", { name: "Sign" }).click()
  await expect(page.locator("#signature")).toHaveText(/^0x[0-9a-f]{130}$/)
  const signature = (await page.locator("#signature").textContent()) as `0x${string}`
  expect(await verifyMessage({ address: wallet.account.address, message: "hello", signature })).toBe(true)
  expect(wallet.requests.map((entry) => entry.method)).toContain("eth_sendTransaction")
})
