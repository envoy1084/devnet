// test/deposit.test.ts
import { devnetTest } from "devnet/vitest"
import { parseEther } from "viem"
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts"
import { getL2TransactionHashes } from "viem/op-stack"
import { expect } from "vitest"

import Local from "./devnet.ts"

const test = devnetTest(Local)

// #region deposit
test("relays an ETH deposit from the L1 to the L2", async ({ devnet, l1, op, account }) => {
  const recipient = privateKeyToAccount(generatePrivateKey()).address

  // viem's OP Stack action finds the portal in the L2 chain's contracts. The chain's type does not declare
  // them, so it is cast.
  const hash = await l1.client.depositTransaction({
    account,
    targetChain: op.chain as never,
    request: { to: recipient, mint: parseEther("1"), value: parseEther("1"), gas: 100_000n },
    chain: null
  })
  const receipt = await l1.client.waitForTransactionReceipt({ hash })
  expect(await op.client.getBalance({ address: recipient })).toBe(0n)

  // Nothing reaches the L2 until the relayer is flushed.
  const [delivery] = await devnet.relayer.flush()

  expect(delivery?.destinationTransactionHash).toBe(getL2TransactionHashes(receipt)[0])
  expect(await op.client.getBalance({ address: recipient })).toBe(parseEther("1"))
})
// #endregion

test("a deposit left pending is gone in the next test", async ({ devnet }) => {
  expect(await devnet.relayer.pending()).toHaveLength(0)
})
