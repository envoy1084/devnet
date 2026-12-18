# devnet/viem/actions/balances

Balances: add ether, set ERC-20 balances and allowances.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions)

## Actions

### addBalance

Since 0.0.1. Stability: unstable.

Adds `value` wei to an address's balance.

```ts
declare function addBalance(
  client: Client,
  parameters: { readonly address: Address; readonly value: bigint }
): Promise<void>
```

### dealErc20

Since 0.0.1. Stability: unstable.

Sets an address's balance of an ERC-20 token.

**Details**

anvil finds the token's balance storage slot itself.

**Gotchas**

Tokens whose balances are not a plain mapping (rebasing tokens, some proxies) fail with "no slot found".

```ts
declare function dealErc20(
  client: Client,
  parameters: { readonly token: Address; readonly to: Address; readonly amount: bigint }
): Promise<void>
```

### setErc20Allowance

Since 0.0.1. Stability: unstable.

Sets the ERC-20 allowance `owner` gives `spender`.

```ts
declare function setErc20Allowance(
  client: Client,
  parameters: { readonly token: Address; readonly owner: Address; readonly spender: Address; readonly amount: bigint }
): Promise<void>
```
