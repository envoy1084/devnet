# devnet/viem/actions/findErc20BalanceSlot

Finding where an ERC-20 token stores a holder's balance, without changing anything.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions) · [Models](#models) · [Utils](#utils)

## Actions

### findErc20BalanceSlot

Since 0.0.1. Stability: unstable.

Finds the storage slot holding `holder`'s balance of `token`.

**Details**

The slots `balanceOf(holder)` reads (from `eth_createAccessList`) are the candidates; each is tried with an
`eth_call` that overrides it with a marker value, so nothing is written. The slot whose override `balanceOf`
returns (or returns in its low bits, for packed balances) is the balance. Proxies work: the slot is in the proxy's
storage. Returns `undefined` when no storage word holds the balance, as for rebasing tokens.

```ts
declare function findErc20BalanceSlot(
  client: Client,
  parameters: { readonly token: Address; readonly holder: Address; readonly blockTag?: BlockTag | undefined }
): Promise<Erc20BalanceLocation | undefined>
```

## Models

### Erc20BalanceLocation

Since 0.0.1. Stability: unstable.

Where a holder's balance is: the storage `slot` of the contract at `address` (the token, or a proxy's storage),
its layout, and `bits` when the balance shares its word with other data (the low `bits` bits hold it).

```ts
interface Erc20BalanceLocation {
  readonly address: Address
  readonly slot: Hex
  readonly layout: Erc20BalanceSlot
  readonly bits: number | undefined
}
```

### Erc20BalanceSlot

Since 0.0.1. Stability: unstable.

How a token lays out balances: a mapping at `slot` (Solidity hashes `holder ‖ slot`, Vyper `slot ‖ holder`), or
a slot found for one holder only, such as Solady's seeded layout.

```ts
type Erc20BalanceSlot =
  | { readonly kind: "mapping"; readonly slot: bigint; readonly order: "key-slot" | "slot-key" }
  | { readonly kind: "raw"; readonly slot: Hex }
```

## Utils

### balanceSlotOf

Since 0.0.1. Stability: unstable.

The storage slot of `holder` for a layout.

```ts
declare function balanceSlotOf(layout: Erc20BalanceSlot, holder: Address): Hex
```
