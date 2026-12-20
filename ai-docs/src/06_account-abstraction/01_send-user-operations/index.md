# Working with ERC-4337 accounts

Start with the dev bundler. Leave `bundler` out of the `aa` configuration to use it. In the default mode the
bundler includes the operation before `eth_sendUserOperation` returns. If your application needs to display
a pending operation, [switch to manual bundling](#choose-when-operations-are-bundled) and call `flush()`
after checking the pending state.

Use `sendUserOperation` when your test needs the result of a call. If the application already creates a viem
bundler client, point it at the local bundler and keep the application's submission and receipt handling.

## Before you start

- See [Modules](../../08_modules/01_modules/index.md) for how devnet caches the deployment.
- `permissionless` (`pnpm add -D permissionless`), only for Kernel and Safe accounts.

## Add the aa module

Match the EntryPoint version to the account implementation used by your application. The account type also
determines whether you need `permissionless`.

Add [`aa`](../../../reference/modules/aa.md#aa) with the chains that need account abstraction:

```ts
// test/devnet.ts
import { defineDevnet, ethereum } from "devnet"
import { aa } from "devnet/modules/aa"

export const Local = defineDevnet({
  chains: { l1: ethereum() },
  modules: [aa({ chains: ["l1"] })]
})
```

On each listed chain, `aa` installs:

- the EntryPoints v0.6, v0.7, v0.8 and v0.9 at their canonical addresses (`entryPoints` selects fewer);
- the accounts you select, `simple` and `simple7702` by default;
- a **dev bundler**, devnet's in-process ERC-4337 bundler, at `devnet.l1.aa.bundler`;
- a mock ERC-7677 paymaster with 1,000 ether deposited per EntryPoint, at `devnet.l1.aa.paymaster`.

Every contract is its real deploy, replayed from public CREATE2 calldata, so addresses match mainnet. Setup runs
once and is cached; an address that already has code, on a fork for example, is kept.

| Account      | EntryPoints | Helper                   | Needs            |
| ------------ | ----------- | ------------------------ | ---------------- |
| `simple`     | all four    | `aa.accounts.simple`     |                  |
| `simple7702` | v0.8, v0.9  | `aa.accounts.simple7702` |                  |
| `kernel@3.3` | v0.7        | `aa.accounts.kernel`     | `permissionless` |
| `safe@1.4.1` | v0.6, v0.7  | `aa.accounts.safe`       | `permissionless` |
| `safe7579`   | v0.7        | `aa.accounts.safe7579`   | `permissionless` |

Select at least one compatible EntryPoint for each account type. TypeScript checks this for literal
configurations. For configurations built at runtime, devnet checks the same constraint when you create the
declaration. `aa({ chains: ["l1"], entryPoints: ["0.6"], accounts: ["kernel@3.3"] })` fails with `aa:
"kernel@3.3" requires EntryPoint "0.7"`.

## Send a user operation

Build an account from an owner key, then call `sendUserOperation`. It signs, sends, bundles and resolves with
the receipt:

```ts
// test/send.ts
import { createDevnet } from "devnet"
import { parseEther } from "viem"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)

const owner = await devnet.accounts.derive("aa: owner", { fund: false })
const account = await devnet.l1.aa.accounts.simple({ owner })
await devnet.l1.setBalance({ address: account.address, value: parseEther("1") })

const { hash, receipt } = await devnet.l1.aa.sendUserOperation({
  account,
  calls: [{ to: "0x000000000000000000000000000000000000dEaD", value: parseEther("0.1") }],
  sponsor: true
})

account.entryPoint.version // => "0.9"
receipt.success // => true
receipt.paymaster === devnet.l1.aa.paymaster.addresses["0.9"] // => true
```

The account is counterfactual: the first user operation deploys it through its factory. `sponsor: true` has the
mock paymaster pay for gas, so the account needs ether only for the `value` it sends. `hash` is the user
operation's hash.

An account uses the newest selected EntryPoint unless you pass `entryPoint: "0.7"`. Drop `sponsor` to pay from
the account's own balance.

A `simple7702` account is the owner's EOA delegated to Simple7702Account. `sendUserOperation` signs the EIP-7702
authorization the first operation needs; pass `authorization` to use your own.

## Send with viem's bundler client

`devnet.l1.aa.bundler.client` returns viem's `BundlerClient` for the chain, with the account and the paymaster
set:

```ts
// test/client.ts
import { createDevnet } from "devnet"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)

const owner = await devnet.accounts.derive("aa: client owner", { fund: false })
const account = await devnet.l1.aa.accounts.simple({ owner })
const bundlerClient = devnet.l1.aa.bundler.client({ account, sponsor: true })

const hash = await bundlerClient.sendUserOperation({
  calls: [{ to: "0x000000000000000000000000000000000000dEaD", value: 0n }]
})
const receipt = await bundlerClient.waitForUserOperationReceipt({ hash })

receipt.success // => true
```

Use this client when the code under test already takes a `BundlerClient`. It polls every 50 ms. For code that
builds its own client, `devnet.l1.aa.bundler.url` serves the same bundler over HTTP, and the paymaster is at
`devnet.l1.aa.paymaster.url`.

## Choose when operations are bundled

The dev bundler's **bundling mode** decides when a user operation lands:

| Mode        | Behavior                                                                                     |
| ----------- | -------------------------------------------------------------------------------------------- |
| `immediate` | The default. Each operation is bundled before `eth_sendUserOperation` returns                |
| `auto`      | Operations are bundled in the background as they arrive                                      |
| `manual`    | Operations wait in the mempool until `flush()`. Use it to test pending operations or bundles |

Pick the mode with a [`Bundler.dev`](../../../reference/effect/Bundler.md#dev) declaration from `devnet/effect`:

```ts
// test/manual.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { Bundler } from "devnet/effect"
import { aa } from "devnet/modules/aa"
import assert from "node:assert/strict"

await using devnet = await createDevnet(
  defineDevnet({
    chains: { l1: ethereum() },
    modules: [aa({ chains: ["l1"], bundler: Bundler.dev({ bundling: "manual" }) })]
  })
)

const owner = await devnet.accounts.derive("aa: manual owner", { fund: false })
const account = await devnet.l1.aa.accounts.simple({ owner })
const bundlerClient = devnet.l1.aa.bundler.client({ account, sponsor: true })

const hash = await bundlerClient.sendUserOperation({
  calls: [{ to: "0x000000000000000000000000000000000000dEaD", value: 0n }]
})
// Query the receipt directly. Waiting for it here would block the call to flush.
await assert.rejects(bundlerClient.getUserOperationReceipt({ hash }), {
  name: "UserOperationReceiptNotFoundError"
})

await devnet.l1.aa.bundler.flush()
const receipt = await bundlerClient.getUserOperationReceipt({ hash })

receipt.success // => true
```

`flush()` bundles every queued operation that is eligible. `sendUserOperation` flushes for you, so it works in
every mode.

`client({ account, bundleOnReceipt: true })` flushes when a receipt is missing, then looks it up again. This
also works after a revert puts the same operation back in the queue. Reading an existing receipt leaves other
queued operations alone.

`immediate` needs a chain that mines on its own. On a chain with manual mining, use `manual` and mine yourself.

## Test a call that reverts

When the call inside a user operation reverts, `sendUserOperation` rejects with a `DevnetError` whose reason is
[`UserOperationReverted`](../../../reference/effect/DevnetError.md#useroperationreverted). Gas estimation refuses a
reverting call, so fix the gas limits to get the operation on chain:

```ts
// test/revert.ts
import { createDevnet, isDevnetError } from "devnet"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)

const owner = await devnet.accounts.derive("aa: revert owner", { fund: false })
const account = await devnet.l1.aa.accounts.simple({ owner })
const gas = {
  callGasLimit: 200_000n,
  verificationGasLimit: 400_000n,
  preVerificationGas: 60_000n,
  paymasterVerificationGasLimit: 100_000n,
  paymasterPostOpGasLimit: 100_000n
}
// An EntryPoint has no function with this selector, so the call reverts.
const call = { to: devnet.l1.aa.entryPoints["0.9"].address, data: "0x12345678" } as const

try {
  await devnet.l1.aa.sendUserOperation({ account, calls: [call], sponsor: true, gas })
} catch (error) {
  if (!isDevnetError(error) || error.reason._tag !== "UserOperationReverted") throw error
  console.log(error.reason.userOpHash, error.reason.decoded)
}

const { receipt } = await devnet.l1.aa.sendUserOperation({
  account,
  calls: [call],
  sponsor: true,
  gas,
  allowFailure: true
})
receipt.success // => false
```

With `callGasLimit`, `verificationGasLimit` and `preVerificationGas` all set, nothing is estimated.
`allowFailure: true` resolves with the failed receipt instead of rejecting.

## Deploy an account without a user operation

`devnet.l1.aa.deploy(account)` deploys an account with a plain transaction: the factory call as the EntryPoint's
SenderCreator makes it, or, for a 7702 account, a delegation sent by devnet's relayer. It resolves with
`undefined` when the account is already deployed.

## Using Effect

The chain's handle carries the same members as effects:

```ts
// test/send-effect.ts
import { Devnet } from "devnet/effect"
import { Effect } from "effect"
import { privateKeyToAccount } from "viem/accounts"

import { Local } from "./devnet.ts"

// anvil's first dev key, public and for local use only
const owner = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80")

export const program = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  const account = yield* l1.aa.accounts.simple({ owner })
  const { receipt } = yield* l1.aa.sendUserOperation({
    account,
    calls: [{ to: "0x000000000000000000000000000000000000dEaD" }],
    sponsor: true
  })
  return receipt.success
})
```

`l1.aa.bundler.flush` and `l1.aa.paymaster.setPolicy` are effects too. See the
[`AaContribution`](../../../reference/modules/aa.md#aacontribution) reference.

## Configuration options

| Option        | Default                        | Effect                                                                    |
| ------------- | ------------------------------ | ------------------------------------------------------------------------- |
| `chains`      | required                       | The chains to install on                                                  |
| `entryPoints` | `["0.6", "0.7", "0.8", "0.9"]` | The EntryPoint versions                                                   |
| `accounts`    | `["simple", "simple7702"]`     | The accounts to install and give helpers for                              |
| `bundler`     | `"dev"`                        | `"dev"`, `"none"`, `Bundler.dev(options)`, `alto()` or `rundler()`        |
| `paymaster`   | `true`                         | `false` starts none; an object sets policies, ERC-20 mode and the deposit |
| `staking`     | `{ factories: true }`          | Approves and stakes Kernel's factory, which ERC-7562 requires             |

`l1.aa.bundler` and `l1.aa.paymaster` are typed from these options: present with the defaults, `undefined` with
`bundler: "none"` or `paymaster: false`. No `!` is needed.

The full list is in [`AaOptions`](../../../reference/modules/aa.md#aaoptions) and
[`DevBundler.Options`](../../../reference/effect/DevBundler.md#options). The `sendUserOperation` options are in
[`SendUserOperationOptions`](../../../reference/modules/aa.md#senduseroperationoptions).

## Common errors

### `UserOperationReverted`

The operation was included, but its call reverted. The message names the decoded error, or the revert data:
`user operation 0x6031… reverted: InsufficientBalance()`. Fix the call, or pass `allowFailure: true` when the
revert is the point of the test.

### `ContractReverted`: reverted during simulation

`[l1] contract reverted: UserOperation reverted during simulation with reason: 0x` means gas estimation ran the
call and it reverted, so nothing was sent. Pass `gas` with fixed limits to send it anyway.

### `RpcFailed` with an `AA21` message

`[l1] use failed with -1: AA21 didn't pay prefund` means a self-paid account has no ether for gas. Fund it with
`setBalance`, or pass `sponsor: true`.

### `UserOperationFailed`

The bundler refused the operation, with its ERC-7769 code and the EntryPoint's `AAxx` reason: `user operation
rejected (-32500): AA23 reverted`. It comes from `request` on a standalone bundler; viem's clients raise viem's
own errors, such as `UserOperationExecutionError`, from the same codes.

| Code     | Meaning (ERC-7769)                                            |
| -------- | ------------------------------------------------------------- |
| `-32500` | Rejected by the EntryPoint: `AA1x`, `AA21`, `AA23` and others |
| `-32501` | Rejected by the paymaster: `AA3x`                             |
| `-32502` | An ERC-7562 rule, in `full` validation                        |
| `-32503` | Outside the validity window: `AA22`, `AA32`                   |
| `-32507` | Signature check failed: `AA24`, `AA34`                        |
| `-32602` | Invalid parameters, such as an unknown EntryPoint             |

See [`UserOperationFailed`](../../../reference/effect/DevnetError.md#useroperationfailed).

### `PackageMissing`

A Kernel or Safe helper needs `permissionless`. Install it: `pnpm add -D permissionless`.

### `UserOperationReceiptNotFoundError` in `manual` mode

The operation is still queued. Call `devnet.l1.aa.bundler.flush()`, or create the client with `bundleOnReceipt:
true`.

### `ModuleFailed` during start, caused by `Unsupported`

`immediate bundling on a chain that does not mine (manual mining) is not supported by dev bundler` means the
chain mines only when asked. Declare the bundler with `Bundler.dev({ bundling: "manual" })` and mine yourself.

### `Unsupported` from `sendUserOperation`

The module was declared with `bundler: "none"`, so there is no bundler to send to. Remove the option, or start a
[standalone bundler](../05_run-a-standalone-bundler/index.md).

## Related guides

- [Sponsor gas with the paymaster](../02_sponsor-gas-with-the-paymaster/index.md)
- [Validate user operations with ERC-7562](../03_validate-user-operations-with-erc-7562/index.md)
- [Test with Vitest](../../02_testing/02_test-with-vitest/index.md)
- The [examples/account-abstraction](https://github.com/envoy1084/devnet/tree/main/examples/account-abstraction) project runs these steps as a Vitest suite.
