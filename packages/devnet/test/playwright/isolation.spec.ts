import { parseEther } from "viem"

import { expect, test } from "./test.ts"

const spender = "0x00000000000000000000000000000000000c0ffe" as const

test.describe.configure({ mode: "serial" })

let first: string | undefined

for (const name of ["first", "second"]) {
  test(`${name} test starts from the baseline and sees it through the routed read`, async ({ account, devnet, page }) => {
    expect(await devnet.l1.client.getBalance({ address: spender })).toBe(BigInt(0))
    await devnet.l1.setBalance({ address: spender, value: parseEther("5") })
    await page.goto(`/?address=${spender}`)
    await page.getByRole("button", { name: "Read balance" }).click()
    await expect(page.locator("#balance")).toHaveText(parseEther("5").toString())
    if (first === undefined) first = account.address
    else expect(account.address).not.toBe(first)
  })
}
