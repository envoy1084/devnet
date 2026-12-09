// src/main.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import assert from "node:assert/strict"
import { parseEther } from "viem"
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts"

import { counterAbi, counterBytecode } from "./counter.ts"

// #region start
const Local = defineDevnet({ chains: { l1: ethereum() } })

// Leaving the scope stops anvil, even when an assertion throws.
await using devnet = await createDevnet(Local)
const { client } = devnet.l1 // a viem client that signs with the first dev account

const deployHash = await client.deployContract({ abi: counterAbi, bytecode: counterBytecode, args: [41n] })
const { contractAddress } = await client.waitForTransactionReceipt({ hash: deployHash })
assert.ok(contractAddress)

const incrementHash = await client.writeContract({
  address: contractAddress,
  abi: counterAbi,
  functionName: "increment"
})
await client.waitForTransactionReceipt({ hash: incrementHash })
const count = await client.readContract({ address: contractAddress, abi: counterAbi, functionName: "count" })
console.log("count:", count)
// #endregion

// #region cheats
const alice = privateKeyToAccount(generatePrivateKey()).address
await devnet.l1.setBalance({ address: alice, value: parseEther("1000") })
console.log("alice:", await client.getBalance({ address: alice }))

const before = await devnet.clock.now()
const after = await devnet.clock.advance("1 day") // mines one block a day later
console.log("advanced:", after - before, "seconds")

const snapshot = await devnet.snapshot()
const setHash = await client.writeContract({
  address: contractAddress,
  abi: counterAbi,
  functionName: "set",
  args: [0n]
})
await client.waitForTransactionReceipt({ hash: setHash })
await devnet.revert(snapshot) // the write and its block are gone
const restored = await client.readContract({ address: contractAddress, abi: counterAbi, functionName: "count" })
console.log("count after revert:", restored)
// #endregion

assert.equal(count, 42n)
assert.equal(await client.getBalance({ address: alice }), parseEther("1000"))
assert.equal(after - before, 86_400n)
assert.equal(restored, 42n)
