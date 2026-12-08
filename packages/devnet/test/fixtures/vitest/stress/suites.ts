import { devnetTest } from "devnet/vitest"
import { encodeFunctionData } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { expect } from "vitest"

import { counterAbi, counterBytecode } from "../../contracts/counter.ts"
import Stress from "./devnet.ts"

const test = devnetTest(Stress)
const holder = "0x00000000000000000000000000000000000057e5"
const tests = Array.from({ length: 10 }, (_, index) => index)

/** Sends from each test's own account and sees only its own writes. */
export const sends = (chain: "l1" | "op") => {
  for (const index of tests) {
    test(`sends ${index} on ${chain}`, async ({ devnet, account }) => {
      const target = devnet.chains[chain]
      expect(await target.client.getBalance({ address: holder })).toBe(0n)
      const { receipt } = await target.send({ account, to: holder, value: BigInt(index + 1) })
      expect(receipt.status).toBe("success")
      expect(await target.client.getBalance({ address: holder })).toBe(BigInt(index + 1))
    })
  }
}

/** Moves the devnet clock and finds it back at the baseline in the next test. */
export const clock = () => {
  for (const index of tests) {
    test(`moves the clock ${index}`, async ({ devnet, l1 }) => {
      const before = (await l1.client.getBlock()).timestamp
      await devnet.clock.advance(`${index + 1} days`)
      const after = (await l1.client.getBlock()).timestamp
      expect(after - before).toBeGreaterThanOrEqual(BigInt((index + 1) * 86_400))
    })
  }
}

/** Takes and reverts snapshots inside a test, which the test's own isolation then reverts. */
export const snapshots = () => {
  for (const index of tests) {
    test(`nests isolation ${index}`, async ({ devnet, l1 }) => {
      {
        await using _inner = await devnet.isolate()
        await l1.setBalance({ address: holder, value: 7n })
        expect(await l1.client.getBalance({ address: holder })).toBe(7n)
      }
      expect(await l1.client.getBalance({ address: holder })).toBe(0n)
      await l1.setBalance({ address: holder, value: BigInt(index) })
    })
  }
}

/** Deploys a contract and writes to it, at the same address every time. */
export const contracts = () => {
  for (const index of tests) {
    test(`deploys and counts ${index}`, async ({ op, account }) => {
      const counter = await op.deploy({
        artifact: { abi: counterAbi, bytecode: counterBytecode },
        args: [BigInt(index)],
        label: "Counter"
      })
      await op.send({
        account,
        to: counter.address,
        data: encodeFunctionData({ abi: counterAbi, functionName: "increment" })
      })
      expect(await counter.contract.read.count()).toBe(BigInt(index + 1))
    })
  }
}

/** Funds accounts without transactions. */
export const accounts = () => {
  for (const index of tests) {
    test(`funds the test's account ${index}`, async ({ l1, op, account }) => {
      expect(await l1.client.getBalance({ address: account.address })).toBe(10n ** 20n)
      expect(await op.client.getBalance({ address: account.address })).toBe(10n ** 20n)
      expect(await l1.client.getTransactionCount({ address: account.address })).toBe(0)
    })
  }
}

/** A file with a devnet of its own, warped far ahead. */
export const isolatedFile = () => {
  const own = test.isolated()
  for (const index of tests) {
    own(`warps its own devnet ${index}`, async ({ devnet, l1 }) => {
      await devnet.clock.advance("365 days")
      expect(await l1.client.getBlockNumber()).toBeGreaterThan(0n)
    })
  }
}

/** Sponsored user operations through the main process's bundler and paymaster. */
export const userOperations = () => {
  for (const index of tests) {
    test(`sends a user operation ${index}`, async ({ l1 }) => {
      const owner = privateKeyToAccount(`0x${(0x5000 + index).toString(16).padStart(64, "0")}`)
      const account = await l1.aa.accounts.simple({ owner })
      const { receipt } = await l1.aa.sendUserOperation({
        account,
        calls: [{ to: holder, value: 0n }],
        sponsor: true
      })
      expect(receipt.success).toBe(true)
      expect(await l1.aa.bundler!.client({ account }).request({ method: "eth_supportedEntryPoints" })).toHaveLength(1)
    })
  }
}
