# devnet/viem/actions/fundErc20

Giving an address an exact ERC-20 balance, without a transaction.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions) · [Models](#models)

## Actions

### fundErc20

Since 0.0.1. Stability: unstable.

Sets `to`'s balance of `token` to exactly `amount`, without a transaction or a block.

**Details**

Strategies, in order, each verified with `balanceOf`: the layout found earlier for this token; devnet's own slot
discovery (`findErc20BalanceSlot`), which handles Vyper's mapping order, proxies and packed balances, keeping the
other bits of a packed word; anvil's `anvil_dealERC20`; and finally `mint`, when given, for tokens with no balance
word (rebasing shares).

**Gotchas**

`totalSupply` is not changed by a slot write.

```ts
declare function fundErc20(
  client: Client,
  parameters: {
    readonly token: Address
    readonly to: Address
    readonly amount: bigint
    readonly mint?: ((amount: bigint) => Promise<unknown>) | undefined
  }
): Promise<{ readonly strategy: FundingStrategy }>
```

## Models

### FundingStrategy

Since 0.0.1. Stability: unstable.

How `fundErc20` set the balance.

```ts
type FundingStrategy = "cached" | "anvil_dealERC20" | "slot" | "mint"
```
