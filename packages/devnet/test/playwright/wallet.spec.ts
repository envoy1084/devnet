import { devnetTest } from "devnet/playwright"

import config from "./fixtures/devnet.ts"
import { expect, test } from "./test.ts"

test("announces the wallet through eip-6963 and window.ethereum, in every frame", async ({ page }) => {
  await page.goto("/")
  await expect(page.locator("#providers")).toHaveText("Devnet")
  await expect(page.locator("#window-ethereum")).toHaveText("present")
  // A second request gets the same provider announced again.
  const reannounced = await page.evaluate(() =>
    new Promise<string>((resolve) => {
      window.addEventListener("eip6963:announceProvider", (event) =>
        resolve((event as CustomEvent<{ readonly info: { readonly rdns: string } }>).detail.info.rdns), { once: true })
      window.dispatchEvent(new Event("eip6963:requestProvider"))
    })
  )
  expect(reannounced).toBe("local.devnet.wallet")
  const child = page.frames().find((frame) => frame !== page.mainFrame())!
  expect(await child.evaluate(() => (window as unknown as { ethereum?: { isDevnet?: boolean } }).ethereum?.isDevnet))
    .toBe(true)
})

test("switching chains from the test reaches the app", async ({ devnet, page, wallet }) => {
  await page.goto("/")
  await page.getByRole("button", { name: "Connect" }).click()
  await expect(page.locator("#account")).toHaveText(wallet.account.address)
  await expect(page.locator("#chain-id")).toHaveText(String(devnet.l1.chainId))
  await wallet.switchChain("l2")
  await expect(page.locator("#chain-id")).toHaveText(String(devnet.l2.chainId))
})

const manual = devnetTest(config, { wallet: { approval: "manual" } })

manual("a manual wallet waits for the test to approve or reject", async ({ page, wallet }) => {
  await page.goto("/")
  await page.getByRole("button", { name: "Connect" }).click()
  // wagmi's injected connector asks for permissions rather than eth_requestAccounts.
  await wallet.approve(await wallet.waitForRequest({ method: /^(eth_requestAccounts|wallet_requestPermissions)$/ }))
  await expect(page.locator("#account")).toHaveText(wallet.account.address)

  await page.getByRole("button", { name: "Sign" }).click()
  await wallet.reject(await wallet.waitForRequest({ method: "personal_sign" }))
  await expect(page.locator("#error")).toContainText("4001")

  await page.getByRole("button", { name: "Send" }).click()
  await wallet.approve(await wallet.waitForRequest({ method: "eth_sendTransaction" }))
  await expect(page.locator("#tx-status")).toHaveText("mined: success")
})
