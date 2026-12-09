// test/userOperation.test.ts
import { userOpSponsored } from "devnet/assert"
import { devnetTest } from "devnet/vitest"
import { parseEther } from "viem"
import { expect } from "vitest"

import Local from "./devnet.ts"

const test = devnetTest(Local)
const recipient = "0x000000000000000000000000000000000000dEaD"

// #region userOperation
test("sends a sponsored user operation with viem's bundler client", async ({ l1, account }) => {
  const smartAccount = await l1.aa.accounts.simple({ owner: account })
  await l1.setBalance({ address: smartAccount.address, value: parseEther("1") })

  // A viem BundlerClient for the dev bundler, with the mock paymaster paying for gas.
  const bundlerClient = l1.aa.bundler!.client({ account: smartAccount, sponsor: true })
  const hash = await bundlerClient.sendUserOperation({ calls: [{ to: recipient, value: parseEther("0.1") }] })
  const receipt = await bundlerClient.waitForUserOperationReceipt({ hash })

  expect(receipt.success).toBe(true)
  expect(await l1.client.getBalance({ address: recipient })).toBe(parseEther("0.1"))
  await userOpSponsored(l1.client, hash, l1.aa.paymaster!.addresses["0.7"])
})
// #endregion

test("sends with devnet's helper, which waits for the receipt", async ({ l1, account }) => {
  const smartAccount = await l1.aa.accounts.simple({ owner: account })

  const { receipt } = await l1.aa.sendUserOperation({
    account: smartAccount,
    calls: [{ to: recipient, value: 0n }],
    sponsor: true
  })

  expect(receipt.success).toBe(true)
  expect(await l1.client.getCode({ address: smartAccount.address })).toBeDefined()
})
