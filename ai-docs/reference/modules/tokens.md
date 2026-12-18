# devnet/modules/tokens

ERC-20 tokens for tests: mock tokens deployed at fixed addresses, or existing tokens adopted by address, with
helpers that set balances and allowances without transactions.

A mock is `MockERC20`: Solady's ERC20 (EIP-2612 `permit` included) with open `mint` and `burn`, deployed by CREATE2
with a salt from its key, so its address depends only on the key, name, symbol and decimals. `fund` and `approve`
write its storage directly and keep `totalSupply` equal to the sum of balances; on an adopted token they use
devnet's funding strategies. `transfer`, `mint` and `burn` send real transactions, for tests that watch events.

```ts
import { … } from "devnet/modules/tokens"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constants](#constants) · [Constructors](#constructors) · [Models](#models)

## Constants

### mockErc20Abi

Since 0.0.1. Stability: unstable.

The ABI of the mock tokens.

```ts
declare const mockErc20Abi: typeof mockErc20.abi
```

## Constructors

### tokens

Since 0.0.1. Stability: unstable.

Deploys mock ERC-20s, or adopts existing ones, on the chains it lists; each token is under its key
(`devnet.l1.tokens.USDC`, and `devnet.l1.contracts.USDC`), with helpers to fund, approve and transfer.

**Details**

Keys name the tokens, so they cannot be the helpers' names (`fund`, `approve`, `transfer`, `mint`, `burn`,
`balances`, `units`, `decimals`). A mock's address depends on its key, name, symbol and decimals, never on other
modules or their order. Helpers on one token run one at a time, so concurrent `fund` calls stay consistent.

**Gotchas**

`fund` on an adopted token writes its balance slot (found by devnet's slot discovery) and leaves `totalSupply`
alone.

```ts
declare function tokens<const Chains extends string, const T extends Readonly<Record<string, TokenSpec>>>(
  options: { readonly chains: ReadonlyArray<Chains>; readonly tokens: T }
): SetupModule.SetupModule<"tokens", Data<T>, Api<keyof T & string>, never, Chains>
```

**Example** (Two mock tokens on two chains)

```ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { tokens } from "devnet/modules/tokens"

const Local = defineDevnet({
  chains: { l1: ethereum(), app: ethereum() },
  modules: [tokens({ chains: ["l1", "app"], tokens: { USDC: { decimals: 6 }, DAI: { decimals: 18 } } })]
})
await using devnet = await createDevnet(Local)
await devnet.app.tokens.fund(alice, { USDC: devnet.app.tokens.units("USDC", "100") })
```

## Models

### Amounts

Since 0.0.1. Stability: unstable.

Amounts by token key, in the token's smallest unit.

```ts
type Amounts<K extends string> = { readonly [S in K]?: bigint }
```

### Api

Since 0.0.1. Stability: unstable.

The helpers of `tokens`, on each chain it lists.

```ts
interface Api<K extends string> {
  readonly fund: (
    holder: Address,
    amounts: Amounts<K>,
    options?: { readonly mine?: boolean | undefined }
  ) => Promise<void>
  readonly approve: (owner: Address, spender: Address, amounts: Amounts<K>) => Promise<void>
  readonly transfer: (from: Account | Address, to: Address, amounts: Amounts<K>) => Promise<void>
  readonly mint: (to: Address, amounts: Amounts<K>) => Promise<void>
  readonly burn: (from: Address, amounts: Amounts<K>) => Promise<void>
  readonly balances: (holder: Address) => Promise<{ readonly [S in K]: bigint }>
  readonly units: (token: K, value: string) => bigint
}
```

**Members**

- `fund`: Sets each balance exactly, without a transaction; `mine` mines a block afterwards.
- `approve`: Sets each allowance `owner` gives `spender`, without a transaction.
- `transfer`: Sends `transfer` transactions: from a local account it signs, or from an address it impersonates (lending it
  ether for gas and setting its balance back afterwards).
- `mint`: Mints with a transaction (a `Transfer` event); an adopted token is funded instead.
- `burn`: Burns with a transaction; an adopted token is funded down instead.
- `balances`: Every token's balance of `holder`.
- `units`: A decimal amount in the token's smallest unit: `units("USDC", "1.5")` is `1500000n`.

### Data

Since 0.0.1. Stability: unstable.

What `tokens` leaves on a chain: each token as a contract under its key, and every token's decimals.

```ts
type Data<T extends Readonly<Record<string, TokenSpec>>> =
  & { readonly [K in keyof T & string]: ContractRef.ContractRef<AbiOf<T[K]>, K> }
  & { readonly decimals: { readonly [K in keyof T & string]: number } }
```

### TokenSpec

Since 0.0.1. Stability: unstable.

A token: a mock to deploy (`decimals`, and a name and symbol, the key by default), or an existing token to adopt
(`address`; its `decimals` are read when omitted).

```ts
type TokenSpec =
  | { readonly decimals: number; readonly name?: string | undefined; readonly symbol?: string | undefined }
  | { readonly address: Address; readonly decimals?: number | undefined }
```
