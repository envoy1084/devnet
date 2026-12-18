/**
 * @title Checking an allowance
 *
 * Use the `account` fixture for a fresh signer in each test. Here we want to observe
 * a reset, so both tests use the same owner and spender from `devnet.accounts`.
 */
// 03_allowance.test.ts
import { devnetTest } from "devnet/vitest"
import { encodeFunctionData } from "viem"
import { expect } from "vitest"
import Local from "./01_declaration.ts"

const test = devnetTest(Local)

test("allows the vault to spend exactly the amount approved", async ({ l1, devnet }) => {
  const [owner, vault] = devnet.accounts
  const amount = l1.tokens.units("USDC", "25")
  const { USDC } = l1.tokens

  await l1.send({
    account: owner!,
    to: USDC.address,
    data: encodeFunctionData({ abi: USDC.abi, functionName: "approve", args: [vault!.address, amount] })
  })

  expect(await USDC.read.allowance([owner!.address, vault!.address])).toBe(amount)
})

test("starts with no allowance", async ({ l1, devnet }) => {
  const [owner, vault] = devnet.accounts
  expect(await l1.tokens.USDC.read.allowance([owner!.address, vault!.address])).toBe(0n)
})
