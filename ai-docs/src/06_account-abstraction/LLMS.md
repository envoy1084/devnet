# Account abstraction

The `aa` module runs an in-process bundler by default. Change the bundler in the declaration to run the same suite against a different implementation.

- [Working with ERC-4337 accounts](./01_send-user-operations/index.md)
- [Testing sponsorship policies](./02_sponsor-gas-with-the-paymaster/index.md)
- [Checking ERC-7562 validation rules](./03_validate-user-operations-with-erc-7562/index.md)
- [Using Alto and Rundler](./04_use-alto-or-rundler/index.md)
- [Keeping a bundler in sync with Anvil](./05_run-a-standalone-bundler/index.md)

## Sponsoring an approval from a smart account

Use the `aa` module to include a bundler and a paymaster. This example checks
that an account with no ether can approve a spender. The token sees the smart
account as the caller, even though its owner signed the operation.

```ts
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
```
