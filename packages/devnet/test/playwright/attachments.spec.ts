import { encodeFunctionData } from "viem"

import { innerAbi, innerBytecode } from "../fixtures/contracts/revert.ts"
import { expect, test } from "./test.ts"

// The attachments reporter checks the outcome: "[report]" tests carry a devnet report, "[no report]" tests none.

test("[report] a failing test carries the wallet log and the decoded revert", async ({ devnet, page, wallet }) => {
  test.fail()
  const deployed = await devnet.l1.client.deployContract({
    abi: innerAbi,
    bytecode: innerBytecode,
    chain: null
  })
  const receipt = await devnet.l1.client.waitForTransactionReceipt({ hash: deployed })
  await page.goto("/")
  await page.getByRole("button", { name: "Connect" }).click()
  await expect(page.locator("#account")).toHaveText(wallet.account.address)
  const failure = await page.evaluate(async ({ to, data }) => {
    const ethereum = (window as unknown as { ethereum: { request: (call: unknown) => Promise<unknown> } }).ethereum
    const [from] = (await ethereum.request({ method: "eth_accounts" })) as Array<string>
    return ethereum.request({ method: "eth_sendTransaction", params: [{ from, to, data }] }).then(
      () => undefined,
      (error: { readonly code: number; readonly message: string }) => ({ code: error.code, message: error.message })
    )
  }, {
    to: receipt.contractAddress!,
    data: encodeFunctionData({ abi: innerAbi, functionName: "fail", args: ["nope"] })
  })
  expect(failure?.code).toBe(3)
  throw new Error("failing on purpose")
})

test("[no report] a passing test carries none", async ({ page }) => {
  await page.goto("/")
  await expect(page.locator("#providers")).toHaveText("Devnet")
})
