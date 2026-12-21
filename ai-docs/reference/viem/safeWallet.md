# devnet/viem/safeWallet

A Safe multisig on a devnet chain, as an app sees one through Safe{Wallet} over WalletConnect: an EIP-1193
provider whose sends are proposals answered with their `safeTxHash`, which the Safe's owners confirm and which run
through `execTransaction` once enough of them have signed.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Models](#models)

## Constructors

### createSafeWallet

Since 0.0.1. Stability: unstable.

Deploys a Safe (or attaches to `address`) and creates a wallet that acts for it as Safe{Wallet} does over
WalletConnect.

**Details**

A new Safe is a proxy of the canonical singleton (the L2 one with `l2`) from the proxy factory, with the
compatibility fallback handler, deployed by the executor (the client's account unless `executor` is given). The
provider answers `eth_sendTransaction` with a proposal's `safeTxHash`, never a transaction hash, and serves
EIP-5792: `wallet_sendCalls` proposes the calls as one Safe transaction (a delegate call to MultiSendCallOnly for
two or more) and answers with its `safeTxHash` as the bundle id; `wallet_getCallsStatus` reports 100 until it is
executed, then 200, or 500 when the execution logged `ExecutionFailure`. Proposals take the Safe's nonces in
order. Each is confirmed by the first owner when proposed; `confirm` adds other owners' signatures (Safe's ECDSA
format, sorted by owner when executed). With `autoExecute`, a proposal executes as soon as it has the Safe's
threshold; otherwise `execute` runs it. Other requests go to the node; `personal_sign`, typed data and other
`wallet_*` methods are refused with 4200.

**Gotchas**

The Safe contracts must be on the chain: `safe({ chains, versions: ["1.4.1"] })` from `devnet/modules/safe`. A
proposal executes only at the Safe's current nonce, so an earlier pending one blocks it. With `safeTxGas` 0 (the
default), a failing call reverts the execution: `execute` throws and the proposal stays pending. The proposals live
in the wallet, so reverting the chain to a snapshot does not forget them.

```ts
declare function createSafeWallet(client: Client<Transport, Chain>, options: SafeWalletOptions): Promise<SafeWallet>
```

**Example** (A 2-of-2 Safe that an app sends through)

```ts
import { createSafeWallet } from "devnet/viem"

const safe = await createSafeWallet(client, { owners: [alice, bob], threshold: 2, autoExecute: true })
const { id } = await safe.client.sendCalls({ calls: [{ to: carol, value: 1n }, { to: dave, value: 2n }] })
// The app sees a pending bundle until the second owner signs.
await safe.confirm(id as `0x${string}`, bob.address)
const { status } = await safe.client.waitForCallsStatus({ id })
// status === "success"
```

## Models

### SafeProposal

Since 0.0.1. Stability: unstable.

A Safe transaction the wallet proposed: what it runs, at which Safe nonce, who confirmed it, and how it ended.

```ts
interface SafeProposal {
  readonly safeTxHash: Hex
  readonly nonce: bigint
  readonly to: Address
  readonly value: bigint
  readonly data: Hex
  readonly operation: 0 | 1
  readonly safeTxGas: bigint
  readonly confirmations: ReadonlyArray<Address>
  readonly status: "pending" | "success" | "failure"
  readonly transactionHash: Hex | undefined
}
```

**Members**

- `safeTxHash`: The EIP-712 hash the owners sign, and the id the wallet answers with.
- `operation`: `0` calls `to`; `1` delegates to it, as a bundle does to MultiSendCallOnly.
- `confirmations`: The owners who signed it, in the order they did.
- `status`: `"failure"` when the execution was mined but its call failed (`ExecutionFailure`).
- `transactionHash`: The `execTransaction` transaction, once executed.

### SafeWallet

Since 0.0.1. Stability: unstable.

A Safe wallet: the Safe, its EIP-1193 provider, a viem transport and wallet client over it, the proposals waiting
for execution, and the owners' side of the multisig (`propose`, `confirm`, `execute`).

```ts
interface SafeWallet {
  readonly address: Address
  readonly version: SafeWalletVersion
  readonly owners: ReadonlyArray<LocalAccount>
  readonly provider: EIP1193Provider
  readonly transport: CustomTransport
  readonly client: WalletClient<CustomTransport, Chain, JsonRpcAccount>
  readonly requests: ReadonlyArray<string>
  readonly pending: ReadonlyArray<SafeProposal>
  readonly propose: (transaction: {
    readonly to: Address
    readonly value?: bigint | undefined
    readonly data?: Hex | undefined
    readonly operation?: 0 | 1 | undefined
  }) => Promise<SafeProposal>
  readonly confirm: (safeTxHash: Hex, owner: Address) => Promise<SafeProposal>
  readonly execute: (safeTxHash: Hex) => Promise<SafeProposal>
}
```

**Members**

- `address`: The Safe's address: the account the wallet reports.
- `transport`: `custom(provider)`: pass it to `createWalletClient`, wagmi's connectors or your app's own client.
- `client`: A wallet client over `transport` whose account is the Safe's address.
- `requests`: The method of every request the wallet received, oldest first.
- `pending`: The proposals not executed yet, oldest first.
- `propose`: Proposes a Safe transaction at the next free nonce, confirmed by the first owner; with `autoExecute`, executes it
  when that is enough.
- `confirm`: Adds `owner`'s signature to a proposal; with `autoExecute`, executes it once it has enough.
- `execute`: Executes a proposal with its confirmations through `execTransaction`, sent by the executor.

### SafeWalletOptions

Since 0.0.1. Stability: unstable.

The options of `createSafeWallet`.

```ts
interface SafeWalletOptions {
  readonly owners: ReadonlyArray<LocalAccount>
  readonly threshold?: number | undefined
  readonly version?: SafeWalletVersion | undefined
  readonly l2?: boolean | undefined
  readonly saltNonce?: bigint | undefined
  readonly address?: Address | undefined
  readonly autoExecute?: boolean | undefined
  readonly safeTxGas?: bigint | undefined
  readonly executor?: LocalAccount | undefined
  readonly chainId?: number | undefined
}
```

**Members**

- `owners`: The owners whose keys the wallet signs with. A new Safe has exactly these owners; an existing one (`address`)
  must count each of them among its owners. The first proposes, and confirms each proposal as it makes it.
- `threshold`: How many confirmations a new Safe needs: 1 by default. An existing Safe keeps its own.
- `version`: The Safe version a new Safe runs: `"1.4.1"` by default. An existing Safe keeps its own.
- `l2`: Whether a new Safe uses the L2 singleton, which logs every execution in full. `false` by default.
- `saltNonce`: The salt nonce of a new Safe's proxy; random by default.
- `address`: An existing Safe to act for, instead of deploying one.
- `autoExecute`: Whether a proposal executes as soon as it has enough confirmations. `false` by default.
- `safeTxGas`: The `safeTxGas` of each proposal: 0 by default, so a failing call reverts the whole execution. With more, the
  execution is mined and logs `ExecutionFailure` instead.
- `executor`: The account that pays for the deploy and the executions; the client's account by default.
- `chainId`: The chain id the wallet reports; the chain's own by default.

### SafeWalletVersion

Since 0.0.1. Stability: unstable.

The Safe versions a Safe wallet runs on.

```ts
type SafeWalletVersion = "1.3.0" | "1.4.1"
```
