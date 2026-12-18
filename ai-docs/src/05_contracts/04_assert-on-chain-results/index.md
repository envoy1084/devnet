# Testing contract behavior with viem

Use `devnet/assert` with a viem client to check what a contract call did. For example, a deposit can emit the
expected event while crediting the wrong owner. Check the balance of the account the application displayed.

For a rejected withdrawal, match the custom error and its arguments. A test that accepts any rejection can also
pass when the RPC is unavailable.

## Before you start

- A test runner. The examples use `devnetTest` from `devnet/vitest`, set up as in
  [Test with Vitest](../../02_testing/02_test-with-vitest/index.md). The assertions take a viem client, so any runner works.
- Contracts loaded from artifacts. See [Deploy contracts from artifacts](../01_deploy-contracts-from-artifacts/index.md).

[`devnet/assert`](../../../reference/assert.md) loads without Effect. Its names follow Hardhat's
`hardhat-viem-assertions`, with the client first.

The examples test a `Vault` that holds deposits of a mock ERC-20 labelled `USDC`. The declaration, the
artifacts, and a helper that deploys both contracts and gives the test's account 100 USDC to deposit:

```ts
// test/devnet.ts
import { defineDevnet, ethereum } from "devnet"

export default defineDevnet({ chains: { l1: ethereum() } })
```

```ts
// src/contracts.ts
import { loadFoundryArtifact } from "devnet/artifacts"
import { parseAbi } from "viem"

export const Vault = await loadFoundryArtifact({ out: "out", contract: "Vault.sol:Vault" }, {
  abi: parseAbi([
    "constructor(address asset)",
    "function asset() view returns (address)",
    "function balanceOf(address owner) view returns (uint256)",
    "function deposit(uint256 amount)",
    "function withdraw(uint256 amount)",
    "event Deposited(address indexed owner, uint256 amount)",
    "event Withdrawn(address indexed owner, uint256 amount)",
    "error Insufficient(uint256 available, uint256 required)"
  ])
})
export const Token = await loadFoundryArtifact({ out: "out", contract: "Token.sol:Token" }, {
  abi: parseAbi([
    "function balanceOf(address owner) view returns (uint256)",
    "function allowance(address owner, address spender) view returns (uint256)",
    "function totalSupply() view returns (uint256)",
    "function mint(address to, uint256 amount)",
    "function approve(address spender, uint256 amount) returns (bool)",
    "function transfer(address to, uint256 amount) returns (bool)",
    "function transferFrom(address from, address to, uint256 amount) returns (bool)",
    "event Transfer(address indexed from, address indexed to, uint256 value)",
    "event Approval(address indexed owner, address indexed spender, uint256 value)",
    "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
    "error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)"
  ])
})
```

```ts
// test/setup.ts
import type { DevnetFixtures } from "devnet/vitest"
import { parseUnits } from "viem"

import { Token, Vault } from "../src/contracts.ts"
import type Local from "./devnet.ts"

export const amount = parseUnits("100", 6)

export const deployVault = async ({ account, l1 }: Pick<DevnetFixtures<typeof Local>, "account" | "l1">) => {
  const usdc = await l1.deploy({ artifact: Token, label: "USDC" })
  const vault = await l1.deploy({ artifact: Vault, args: [usdc.address] })
  const token = { account, address: usdc.address, abi: usdc.abi }
  await l1.client.writeContractSync({ ...token, functionName: "mint", args: [account.address, amount] })
  await l1.client.writeContractSync({ ...token, functionName: "approve", args: [vault.address, amount] })
  // What every write to the vault from the test's account shares.
  const asAccount = { account, address: vault.address, abi: vault.abi } as const
  return { asAccount, usdc, vault }
}
```

`writeContractSync` returns once the transaction is mined, so the next call sees its effect.

## Assert a revert

Match the contract that raised the error. For example, a vault can propagate an ERC-20 error from
`transferFrom`. Use the token ABI to decode that error.

The assertion accepts a Promise or a function that returns one.

```ts
// test/reverts.test.ts
import { anyValue, revert, revertWith, revertWithCustomError, revertWithCustomErrorWithArgs } from "devnet/assert"
import { devnetTest } from "devnet/vitest"
import { expect } from "vitest"

import Local from "./devnet.ts"
import { amount, deployVault } from "./setup.ts"

const test = devnetTest(Local)

test("refuses what the vault cannot do", async ({ account, l1 }) => {
  const { asAccount, usdc, vault } = await deployVault({ account, l1 })
  const deposit = (value: bigint) => l1.client.writeContract({ ...asAccount, functionName: "deposit", args: [value] })
  const withdraw = (value: bigint) => l1.client.writeContract({ ...asAccount, functionName: "withdraw", args: [value] })

  await revertWith(l1.client, deposit(0n), "Vault: zero amount")
  await revertWithCustomError(l1.client, withdraw(amount), vault, "Insufficient")
  await revertWithCustomErrorWithArgs(l1.client, () => withdraw(amount), vault, "Insufficient", [0n, anyValue])

  // The vault calls the token, and the token reverts: pass the contract that declares the error.
  await revertWithCustomError(l1.client, deposit(amount + 1n), usdc, "ERC20InsufficientAllowance")

  const decoded = await revert(l1.client, withdraw(1n))
  expect(decoded).toMatchObject({ kind: "custom", errorName: "Insufficient", args: [0n, 1n] })
})
```

Each assertion resolves when the call reverted as expected.

- [`revertWith`](../../../reference/assert.md#revertwith) checks the `Error(string)` reason exactly.
- [`revertWithCustomError`](../../../reference/assert.md#revertwithcustomerror) checks the error's name, which is typed
  from the contract's ABI.
- [`revertWithCustomErrorWithArgs`](../../../reference/assert.md#revertwithcustomerrorwithargs) also checks the
  arguments, position by position. Each is a value or a predicate; `anyValue` accepts anything.
- [`revert`](../../../reference/assert.md#revert) only checks that the call reverted, and returns the decoded revert
  for your own checks.

The revert may come from a contract the call reached, not only from the one called. A transaction that was mined
and reverted counts too, so a send with a fixed `gas` limit works.

## Assert an event

[`emit`](../../../reference/assert.md#emit) and [`emitWithArgs`](../../../reference/assert.md#emitwithargs) take a
transaction: a hash, a receipt, the result of a handle's `send`, or a promise or function of one of those:

```ts
// test/events.test.ts
import { emit, emitWithArgs } from "devnet/assert"
import { devnetTest } from "devnet/vitest"

import Local from "./devnet.ts"
import { amount, deployVault } from "./setup.ts"

const test = devnetTest(Local)

test("emits Deposited", async ({ account, l1 }) => {
  const { asAccount, usdc, vault } = await deployVault({ account, l1 })

  const deposit = l1.client.writeContract({ ...asAccount, functionName: "deposit", args: [amount] })
  await emitWithArgs(l1.client, deposit, vault, "Deposited", { owner: account.address, amount })
  await emit(l1.client, deposit, usdc, "Transfer")
})
```

Arguments are matched by name, any subset of them, or by position in an array. Any one matching log passes.

The contract's `address` filters logs: the vault's `Deposited` must come from the vault. Pass `{ abi }` alone to
accept the event from any address.

## Assert balance changes

[`balancesHaveChanged`](../../../reference/assert.md#balanceshavechanged) checks ether, and
[`erc20BalancesHaveChanged`](../../../reference/assert.md#erc20balanceshavechanged) checks a token:

```ts
// test/balances.test.ts
import { balancesHaveChanged, erc20AllowanceIs, erc20BalancesHaveChanged } from "devnet/assert"
import { devnetTest } from "devnet/vitest"
import { encodeFunctionData, parseEther } from "viem"

import Local from "./devnet.ts"
import { amount, deployVault } from "./setup.ts"

const test = devnetTest(Local)
const treasury = "0x000000000000000000000000000000000000dEaD"

test("moves ether and tokens", async ({ account, l1 }) => {
  const { usdc, vault } = await deployVault({ account, l1 })

  const tip = l1.send({ account, to: treasury, value: parseEther("1") })
  await balancesHaveChanged(l1.client, tip, [
    { address: account.address, amount: -parseEther("1") },
    { address: treasury, amount: parseEther("1") }
  ])

  const deposit = l1.send({
    account,
    to: vault.address,
    data: encodeFunctionData({ abi: vault.abi, functionName: "deposit", args: [amount] })
  })
  await erc20BalancesHaveChanged(l1.client, deposit, usdc, [
    { address: account.address, amount: -amount },
    { address: vault.address, amount }
  ])
  await erc20AllowanceIs(l1.client, usdc, account.address, vault.address, 0n)
})
```

`balancesHaveChanged` reads the transaction's own state diff, so it is exact even when other transactions share
its block. The sender's fee is added back, so `-parseEther("1")` is the value sent; pass `{ includeFee: true }`
to count the fee as well.

`erc20BalancesHaveChanged` compares balances at the block before and the transaction's block, so the transaction
must be alone in its block. [`erc20AllowanceIs`](../../../reference/assert.md#erc20allowanceis) reads the allowance
now.

## Read a failed assertion

A failed assertion throws [`DevnetAssertionError`](../../../reference/assert.md#devnetassertionerror). Its message
names the assertion, what it got, and the deepest failing frame of the trace when there is one:

```text
revertWithCustomErrorWithArgs: expected Insufficient(1n, 5n), got Insufficient(0n, 5n)

[24092] Vault::withdraw(5)
└─ ← [Revert] Insufficient(0, 5)
```

```text
revertWith: expected reason "Vault: zero amount", got ERC20InsufficientAllowance("0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512", 0n, 5n)

[3624] USDC::transferFrom(0xb0dA0Cec0736Da0D41ef16eFa02d3B227efB84D8, 0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512, 5)
└─ ← [Revert] ERC20InsufficientAllowance(0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512, 0, 5)
```

The error carries `actual` and `expected`, so Vitest shows a diff. An RPC failure that is not a revert is
rethrown as it is, not as an assertion failure.

## Assert on user operations

With the [`aa` module](../../../reference/modules/aa.md), the user-operation assertions read the EntryPoint's
events (v0.6 to v0.9) for one operation:

```ts
// scripts/user-operations.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { userOpCompliant, userOpEmitted, userOpSponsored, userOpSucceeded } from "devnet/assert"
import { aa } from "devnet/modules/aa"
import { encodeFunctionData, parseUnits } from "viem"
import type { UserOperation } from "viem/account-abstraction"
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts"

import { Token } from "../src/contracts.ts"

await using devnet = await createDevnet(
  defineDevnet({ chains: { l1: ethereum() }, modules: [aa({ chains: ["l1"] })] })
)
const { client } = devnet.l1
const usdc = await devnet.l1.deploy({ artifact: Token, label: "USDC" })
const account = await devnet.l1.aa.accounts.simple({ owner: privateKeyToAccount(generatePrivateKey()) })
const mint = {
  to: usdc.address,
  data: encodeFunctionData({ abi: usdc.abi, functionName: "mint", args: [account.address, parseUnits("5", 6)] })
}

const sent = await devnet.l1.aa.sendUserOperation({ account, calls: [mint], sponsor: true })
await userOpSucceeded(client, sent)
await userOpSponsored(client, sent)
await userOpEmitted(client, sent, usdc, "Transfer", { to: account.address })

const bundler = devnet.l1.aa.bundler!
// viem types every field of a prepared operation as optional; it is complete at run time.
const prepared = await bundler.client({ account, sponsor: true }).prepareUserOperation({
  calls: [mint]
}) as UserOperation
const operation = { ...prepared, signature: await account.signUserOperation(prepared) }
await userOpCompliant(bundler, operation, { entryPoint: account.entryPoint.address })
```

- `userOpSucceeded` returns the operation's outcome; `userOpReverted`, `userOpRevertedWith` and
  `userOpRevertedWithCustomError` check a reverted call, sent with `allowFailure: true`.
- `userOpSponsored` checks that a paymaster paid, or a given one.
- `userOpEmitted` sees only the operation's own events, never those of another operation in the same bundle.
- [`userOpCompliant`](../../../reference/assert.md#useropcompliant) runs the dev bundler's full ERC-7562 validation
  without admitting the operation, and fails listing every rule the account, factory or paymaster breaks.

## Using Effect

The `Assert` module of `devnet/effect` has the same names, with the chain handle instead of the client. The call
or transaction may be an effect, such as `l1.send(…)`:

```ts
// test/vault.effect.ts
import { Assert, Chain, Devnet } from "devnet/effect"
import { Effect } from "effect"
import { encodeFunctionData, parseUnits } from "viem"

import { Vault } from "../src/contracts.ts"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }) {}

export const withdrawTooMuch = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  const vault = yield* l1.deploy({ artifact: Vault, args: ["0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"] })

  const withdraw = l1.send({
    to: vault.address,
    data: encodeFunctionData({ abi: vault.abi, functionName: "withdraw", args: [parseUnits("1", 6)] })
  })
  yield* Assert.revertWithCustomError(l1, withdraw, vault, "Insufficient")
})
```

A failed assertion is a defect carrying `DevnetAssertionError`: a test that asserts wrongly is broken, not
recoverable. An effect that fails with something other than `ContractReverted` or `UserOperationReverted` fails
the assertion with that error unchanged. `userOpCompliant` has no `Assert` counterpart; use
`DevBundler.validate`.

## Common errors

### `expected a revert, but the call succeeded`

The call went through. Check the arguments and the state the test set up before it, such as a balance or an
allowance.

### `expected custom error Insufficient, got …`

The call reverted with another error. A message such as `got ERC20InsufficientAllowance(…)` means a contract the
call reached reverted first; the trace in the message shows which. To assert that error, pass the contract whose
ABI declares it.

### `MultipleTransactionsInBlockError`

`erc20BalancesHaveChanged` found other transactions in the transaction's block. Send it alone, and wait for it
before sending the next one, or assert on its `Transfer` events with `emitWithArgs`.

### `devnet/assert: expected a transaction hash, a receipt or a send result`

`emit`, `emitWithArgs` and the balance assertions take a transaction. A read call or a simulation gives none;
pass the write or the send.

### `expected the transaction to emit Deposited`

No log of the transaction decodes as that event from the contract's address. Check that you passed the contract
that emits it: a token's `Transfer` comes from the token, not from the vault that called it.

## Related guides

- [Debug reverts and traces](../05_debug-reverts-and-traces/index.md)
- [Test with Vitest](../../02_testing/02_test-with-vitest/index.md)
- [`devnet/assert` reference](../../../reference/assert.md)
- [`Assert` reference](../../../reference/effect/Assert.md)
