/**
 * @title Sponsoring an approval from a smart account
 *
 * Use the `aa` module to include a bundler and a paymaster. This example checks
 * that an account with no ether can approve a spender. The token sees the smart
 * account as the caller, even though its owner signed the operation.
 */
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { aa } from "devnet/modules/aa"
import { tokens } from "devnet/modules/tokens"
import assert from "node:assert/strict"
import { encodeFunctionData } from "viem"

const Local = defineDevnet({
  chains: { l1: ethereum() },
  modules: [
    aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"] }),
    tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } })
  ]
})

await using devnet = await createDevnet(Local)
const { l1 } = devnet
const owner = await devnet.accounts.derive("owner", { fund: false })
const account = await l1.aa.accounts.simple({ owner })
const spender = devnet.accounts[1]!.address
const amount = l1.tokens.units("USDC", "25")
const { USDC } = l1.tokens

const { receipt } = await l1.aa.sendUserOperation({
  account,
  sponsor: true,
  calls: [{
    to: USDC.address,
    data: encodeFunctionData({ abi: USDC.abi, functionName: "approve", args: [spender, amount] })
  }]
})

// Inclusion alone does not tell us whether the account's call succeeded.
assert.equal(receipt.success, true)
assert.equal(receipt.paymaster, l1.aa.paymaster!.addresses["0.7"])
assert.equal(await USDC.read.allowance([account.address, spender]), amount)
assert.equal(await l1.client.getBalance({ address: account.address }), 0n)
