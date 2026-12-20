# Test batched calls with a wallet

anvil answers `wallet_sendCalls`, `wallet_getCallsStatus` and `wallet_getCapabilities` with "Method not found",
so an app that batches calls with EIP-5792 cannot send through a plain devnet account. `chain.wallet(account)`
gives that account a wallet that serves them. It is an EIP-1193 provider, a viem transport over it and a wallet
client. It signs as the account and sends through the chain's node.

```ts
// wallet.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { parseEther } from "viem"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
const alice = await devnet.accounts.derive("bundles: alice")
const shop = "0x000000000000000000000000000000000000c0de"

const wallet = devnet.l1.wallet(alice, { atomic: true })
const { id } = await wallet.client.sendCalls({
  calls: [{ to: shop, value: parseEther("1") }, { to: shop, value: parseEther("2") }]
})
const result = await wallet.client.waitForCallsStatus({ id })
result.status // => "success"
result.receipts?.length // => 2
await devnet.l1.client.getBalance({ address: shop }) // => 3000000000000000000n
```

viem's `sendCalls`, `getCallsStatus`, `waitForCallsStatus`, `getCapabilities` and `showCallsStatus` run
unchanged. The wallet sends the whole bundle before `wallet_sendCalls` answers, so `waitForCallsStatus` returns
at once, without polling.

To test your app's own client, give it `wallet.transport`, or `wallet.provider` wherever the app expects an
injected provider. `wallet.client` uses the account's address only, so viem sends every request through the
wallet instead of signing locally. `wallet.requests` lists the method of every request the wallet received, so a
test can assert that the app bundled (`["wallet_sendCalls"]`) or fell back to one `eth_sendTransaction` per call.

## Atomic and non-atomic bundles

`atomic` decides what `wallet_getCapabilities` reports and what a failed call does. It is `false` by default, as
for a plain account.

| Option          | `atomic` capability | When a call fails                                                       |
| --------------- | ------------------- | ----------------------------------------------------------------------- |
| `atomic: true`  | `"supported"`       | Every call is undone. Status 500, no receipts, no state change          |
| `atomic: false` | `"unsupported"`     | The wallet stops. The calls before stay mined. Status 600 (or 500, 400) |

An atomic bundle runs one transaction per call, in order, inside an `evm_snapshot`. When a call would revert, or
reverts, the wallet reverts to the snapshot. Each call is mined in its own block, with the account as
`msg.sender`. Without `atomic`, a bundle sent with `forceAtomic: true` (`atomicRequired`) fails with 5760.

viem wraps the wallet's refusals in a `TransactionExecutionError`. Its cause is the provider error:
`UserRejectedRequestError` (4001), `AtomicityNotSupportedError` (5760) and so on.

A failed bundle is a status, not a rejection. `waitForCallsStatus` resolves with `status: "failure"` and the
`statusCode`, unless you pass `throwOnFailure: true`.

## Stop a flow part way

`rejectAfter: n` approves the first `n` sends, each an `eth_sendTransaction` or a `wallet_sendCalls`, and then
rejects every later one with 4001, as a user who stops approving would. Use it to test
a flow that sends several steps and must resume after an interruption:

```ts
// interrupted.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { type BaseError, parseEther, UserRejectedRequestError } from "viem"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
const shop = "0x000000000000000000000000000000000000c0de"
const wallet = devnet.l1.wallet(await devnet.accounts.derive("steps: alice"), { rejectAfter: 1 })

await wallet.client.sendTransaction({ to: shop, value: parseEther("1") }) // the first step is approved
const refused = await wallet.client.sendTransaction({ to: shop, value: parseEther("1") }).then(
  () => undefined,
  (error: BaseError) => error
)
refused?.walk((cause) => cause instanceof UserRejectedRequestError)?.name // => "UserRejectedRequestError"
```

The rejection comes before anything is sent, so a refused bundle never sends part of its calls.

## Capabilities and chains

| Option        | What the wallet does                                                                                |
| ------------- | --------------------------------------------------------------------------------------------------- |
| `paymaster`   | Reports ERC-7677's `paymasterService` and accepts it in `sendCalls`. The account still pays the gas |
| `chainId`     | Reports this chain id instead of the chain's, and refuses to switch to any other (4902)             |
| `rejectAfter` | Rejects every send after the n-th with 4001                                                         |

A non-optional capability the wallet does not support fails with 5700, and a bundle for another chain id with
5710. `chainId` tests the wrong-chain path of an app: viem's `sendTransaction` and `sendCalls` then fail before
anything is sent.

## With Effect

The Effect handle's `wallet` has the same options. `wallet.use` runs viem calls on its client as an effect, and a
refused request fails with a `DevnetError` whose reason is `RpcFailed` with the provider's `code`:

```ts
// wallet-effect.ts
import { Chain, Devnet } from "devnet/effect"
import { Effect } from "effect"
import { parseEther } from "viem"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }) {}

export const bundle = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  const wallet = l1.wallet(l1.accounts[1]!, { atomic: true })
  return yield* wallet.use(async (client) => {
    const { id } = await client.sendCalls({ calls: [{ to: l1.accounts[2]!.address, value: parseEther("1") }] })
    return client.waitForCallsStatus({ id })
  })
})
```

Without a devnet handle, `createDevnetWallet(client, { account, atomic })` from `devnet/viem` builds the same
wallet over any viem client with a chain.

## In the browser

The Playwright test wallet serves the same EIP-5792 methods with the same implementation:
`devnetTest(config, { wallet: { atomic: true, paymaster: true } })`. Use `approval: "manual"` to reject a send
there. See [Test a dApp with Playwright](../../02_testing/04_test-a-dapp-with-playwright/index.md).

## Gotchas

- The node must mine on its own: automine (the default) or interval mining. In manual mining mode a send waits
  until it times out.
- A failed atomic bundle reverts everything mined since it started. The wallet runs its own sends one at a time,
  but a transaction another client sends to the chain during the bundle is reverted with it.
- The wallet keeps its bundles in memory. After a test reverts the chain, `getCallsStatus` still reports a
  bundle's old receipts.

## Related guides

- [Accounts and funding](../01_accounts-and-funding/index.md): where the account comes from.
- [Sponsor gas with the paymaster](../../06_account-abstraction/02_sponsor-gas-with-the-paymaster/index.md): real
  sponsorship for smart accounts.
- [Isolation and snapshots](../../02_testing/05_isolation-and-snapshots/index.md): reverting a test's changes.
