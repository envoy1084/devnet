# devnet/viem/wallet

A wallet for one local account on a devnet chain, as an app would see an injected one: an EIP-1193 provider that
signs and sends as the account and serves EIP-5792 (`wallet_sendCalls`, `wallet_getCallsStatus`,
`wallet_getCapabilities`, `wallet_showCallsStatus`), which anvil does not.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Models](#models)

## Constructors

### createDevnetWallet

Since 0.0.1. Stability: unstable.

Creates a wallet for `account` that sends through `client`'s node.

**Details**

The wallet signs locally and sends with `eth_sendRawTransactionSync`, so a send answers once it is mined. It
answers `eth_accounts`, `eth_chainId`, `personal_sign`, `eth_signTypedData_v4`, `eth_sendTransaction` and the
EIP-5792 methods itself, refuses `eth_sign` and other `wallet_*` methods with 4200, and forwards the rest to the
node. `wallet_sendCalls` sends the bundle, one transaction per call in order, before it answers, so its status is
final at once and viem's `waitForCallsStatus` returns without polling. An atomic bundle runs inside an
`evm_snapshot` and is reverted when a call reverts: status 500, no receipts, no state change. A bundle that is
not atomic stops at the first failure and keeps what was mined (600, or 500 or 400 when nothing succeeded).

**Gotchas**

The node must mine on its own (automine, the default, or interval mining). A failed atomic bundle reverts
everything mined since it started: the wallet runs its own sends one at a time, but sends from other clients to
the chain meanwhile are reverted too. Each atomic bundle that succeeds leaves its `evm_snapshot` id unused.

```ts
declare function createDevnetWallet(
  client: Client<Transport, Chain>,
  parameters: DevnetWalletOptions & { readonly account: LocalAccount }
): DevnetWallet
```

**Example** (Sending an atomic bundle with viem)

```ts
import { createDevnetWallet } from "devnet/viem"

const wallet = createDevnetWallet(client, { account, atomic: true })
const { id } = await wallet.client.sendCalls({ calls: [{ to: alice, value: 1n }, { to: bob, value: 2n }] })
const { status } = await wallet.client.waitForCallsStatus({ id })
// status === "success"
```

## Models

### DevnetWallet

Since 0.0.1. Stability: unstable.

A devnet wallet: its EIP-1193 provider, a viem transport and wallet client over it, and the methods it was asked.

```ts
interface DevnetWallet {
  readonly account: LocalAccount
  readonly provider: EIP1193Provider
  readonly transport: CustomTransport
  readonly client: WalletClient<CustomTransport, Chain, JsonRpcAccount>
  readonly requests: ReadonlyArray<string>
}
```

**Members**

- `account`: The account the wallet signs with.
- `transport`: `custom(provider)`: pass it to `createWalletClient`, wagmi's connectors or your app's own client.
- `client`: A wallet client over `transport` whose account is the address only, so viem sends every request through the
  wallet instead of signing locally.
- `requests`: The method of every request the wallet received, oldest first. The array is live: a reference taken before a
  send (`const { requests } = wallet`) shows the requests made after it.

### DevnetWalletOptions

Since 0.0.1. Stability: unstable.

The options of `createDevnetWallet`.

```ts
interface DevnetWalletOptions {
  readonly atomic?: boolean | undefined
  readonly paymaster?: boolean | undefined
  readonly chainId?: number | undefined
  readonly rejectAfter?: number | undefined
}
```

**Members**

- `atomic`: Whether bundles are atomic: all their calls or none. `wallet_getCapabilities` reports `atomic` as `"supported"`
  or `"unsupported"`, and `atomicRequired` bundles fail with 5760 without it. `false` by default.
- `paymaster`: Whether `wallet_getCapabilities` reports ERC-7677's `paymasterService` and `wallet_sendCalls` accepts it. The
  account still pays the gas. `false` by default.
- `chainId`: The chain id the wallet reports; the chain's own by default. It refuses to switch to any other.
- `rejectAfter`: Approves this many sends (`eth_sendTransaction` or `wallet_sendCalls` requests), then rejects every later one
  with 4001, as a user who stops approving would. Unlimited by default.
