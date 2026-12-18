# Preparing balances and allowances

Set a balance or an allowance directly when it is a precondition of the test. This keeps the setup from mining
an extra block or consuming a nonce.

If the behavior you are testing depends on a `Transfer` or `Approval` log, send the transaction that emits it. A
direct storage write cannot produce that log.

## Before you start

- A devnet you can start with `createDevnet`. See [Accounts and funding](../01_accounts-and-funding/index.md)
  for why funding writes state instead of sending transfers.
- An ERC-20 token on the chain. The examples use a mock USDC from the
  [`tokens`](../../../reference/modules/tokens.md#tokens) module; any ERC-20 works, including one on a fork.

The examples share one declaration:

```ts
// test/devnet.ts
import { defineDevnet, ethereum } from "devnet"
import { tokens } from "devnet/modules/tokens"

export const Local = defineDevnet({
  chains: { l1: ethereum() },
  modules: [tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } })]
})
```

## Derive a funded account for each test

Derive a second account when a test needs two roles, such as an owner and a spender. Grant the allowance from
the owner to the address that calls `transferFrom`.

Call `devnet.accounts.derive` with a label. It returns a viem account with its own key, funded with 100 ether on
every chain:

```ts
// test/derive.ts
import { createDevnet } from "devnet"
import { formatEther, parseEther } from "viem"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)

const alice = await devnet.accounts.derive("swap: alice")
const bob = await devnet.accounts.derive("swap: bob", { fund: { ether: parseEther("5") } })
const carol = await devnet.accounts.derive("swap: carol", { fund: false })

alice.address // => "0x43C875A7b77eaEb7a23f4A05A292754F6a10f82a"
formatEther(await devnet.l1.client.getBalance({ address: alice.address })) // => "100"
formatEther(await devnet.l1.client.getBalance({ address: bob.address })) // => "5"
formatEther(await devnet.l1.client.getBalance({ address: carol.address })) // => "0"
```

The key comes from the devnet's `id` and the label, so `"swap: alice"` is the same address in every run. Tests
that use their own labels never share nonces or balances.

`fund: { chains: ["l1"] }` funds only the chains listed. `index` gives a second key for the same label.

## Set an ether balance

`setBalance` sets an address's balance to an exact amount, in wei:

```ts
// test/ether.ts
import { createDevnet } from "devnet"
import { parseEther } from "viem"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)
const alice = await devnet.accounts.derive("ether: alice")

await devnet.l1.setBalance({ address: alice.address, value: parseEther("1") })
await devnet.l1.client.getBalance({ address: alice.address }) // => 1000000000000000000n
```

## Give an address a token balance

`fund` sets ether and token balances in one call. `tokens` maps each token address to the exact balance, in the
token's smallest unit:

```ts
// test/tokens.ts
import { createDevnet } from "devnet"
import { erc20Abi, parseEther, parseUnits } from "viem"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)
const alice = await devnet.accounts.derive("tokens: alice")
const usdc = devnet.l1.tokens.USDC.address

await devnet.l1.fund({
  address: alice.address,
  ether: parseEther("2"),
  tokens: { [usdc]: parseUnits("250", 6) }
})

await devnet.l1.client.readContract({
  address: usdc,
  abi: erc20Abi,
  functionName: "balanceOf",
  args: [alice.address]
}) // => 250000000n
await devnet.l1.client.getBlockNumber() // => 1n: funding mined no block
```

`dealErc20({ token, to, amount })` sets one token balance the same way.

devnet finds where the token stores the balance, in this order, and checks each result with `balanceOf`:

1. The cached layout, checked with an `eth_call` override before writing. A rollback can reuse a token address.
2. Its own **slot discovery**: it reads the slots `balanceOf` touches and tries each with an `eth_call` override,
   so nothing is written until the slot is found. This handles Vyper's mapping order, proxies and packed balances,
   whose other bits it keeps.
3. anvil's `anvil_dealERC20`.

A slot write does not change `totalSupply`. Funding mines no block unless you pass `mine: true`, for services
that read state by block number.

## Set an allowance

`setAllowance` writes the allowance `owner` gives `spender`, then reads it back:

```ts
// test/allowance.ts
import { createDevnet } from "devnet"
import { parseUnits } from "viem"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)
const alice = await devnet.accounts.derive("allowance: alice")
const router = "0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af"

await devnet.l1.setAllowance({
  token: devnet.l1.tokens.USDC.address,
  owner: alice.address,
  spender: router,
  amount: parseUnits("100", 6)
})
```

## Fund a Tempo fee token

On a [Tempo](../../03_chains/04_use-tempo/index.md) chain, transactions pay fees in a token, not in ether. `derive`
funds the chain's fee token too: by default, the ether amount at the token's 6 decimals, so 100 tokens for 100
ether. `tempo.fundFeeToken` adds more and returns the new balance:

```ts
// test/tempo.ts
import { createDevnet, defineDevnet, tempo } from "devnet"
import { parseEther, parseUnits } from "viem"

await using devnet = await createDevnet(defineDevnet({ chains: { pay: tempo() } }))

const alice = await devnet.accounts.derive("pay: alice")
await devnet.pay.tempo.fundFeeToken({ to: alice.address, amount: parseUnits("50", 6) })
// => { token: "0x20c0000000000000000000000000000000000000", balance: 150000000n }

const bob = await devnet.accounts.derive("pay: bob", {
  fund: { ether: parseEther("1"), feeToken: parseUnits("5", 6) }
})
```

`fundFeeToken` funds the chain's fee token, PathUSD unless `tempo({ feeToken })` names another; pass `token` for
a different one. `setFeeTokenBalance` sets an exact balance instead of adding.

## Fund without a devnet

The same strategies are viem actions in `devnet/viem`, for any anvil client.
[`fundErc20`](../../../reference/viem.md#funderc20) reports which strategy worked:

```ts
// test/standalone.ts
import { createDevnet } from "devnet"
import { fundErc20 } from "devnet/viem"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)
const carol = await devnet.accounts.derive("standalone: carol", { fund: false })

await fundErc20(devnet.l1.client, { token: devnet.l1.tokens.USDC.address, to: carol.address, amount: 5n })
// => { strategy: "slot" }
```

`fundErc20` takes `mint` as a last resort, for tokens with no balance slot, such as rebasing shares.
[`findErc20BalanceSlot`](../../../reference/viem.md#finderc20balanceslot) returns the slot without writing it.

The `dealErc20` action of `devnet/viem` is anvil's `anvil_dealERC20` alone. The chain handle's `dealErc20` uses
every strategy.

## Using Effect

`Accounts.derive` takes the declaration, and the chain handle has the same verbs as effects:

```ts
// test/funding.effect.ts
import { Accounts, Devnet } from "devnet/effect"
import { Effect } from "effect"
import { parseEther, parseUnits } from "viem"

import { Local } from "./devnet.ts"

export const program = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  const alice = yield* Accounts.derive(Local, "swap: alice")
  yield* l1.fund({
    address: alice.address,
    ether: parseEther("2"),
    tokens: { [l1.tokens.USDC.address]: parseUnits("250", 6) }
  })
})
```

## Configuration options

| Option of `derive` | Default             | Effect                                                    |
| ------------------ | ------------------- | --------------------------------------------------------- |
| `index`            | `0`                 | Another key for the same label                            |
| `fund`             | 100 ether, everyone | `false` funds nothing                                     |
| `fund.chains`      | every chain         | The chains to fund                                        |
| `fund.ether`       | `parseEther("100")` | Ether on each chain, in wei                               |
| `fund.feeToken`    | ether at 6 decimals | Fee-token units on Tempo chains, in the token's base unit |

See [`Accounts.derive`](../../../reference/effect/Accounts.md#derive) and
[`ChainHandle`](../../../reference/devnet.md#chainhandle) for the rest.

## Common errors

### `FundingFailed`

No strategy produced the balance, and the message lists those tried: `could not fund 0x3ADd… with 0x0000…dEaD
(tried slot, anvil_dealERC20)`. The address is not an ERC-20, or the token computes balances instead of storing
them. Call `fundErc20` with `mint`, or transfer from a holder with `impersonate`.

### A service does not see the new balance

Funding writes state without a block, so a service that reads by block number sees the old value. Pass `mine:
true` to `fund`.

### `totalSupply` does not match the balances

A slot write changes one balance only. Mock tokens from the `tokens` module keep `totalSupply` in step when you
use their own `fund`. See [Add tokens and price feeds](../03_add-tokens-and-price-feeds/index.md).

## Related guides

- [Add tokens and price feeds](../03_add-tokens-and-price-feeds/index.md)
- [Capture real contract state](../../05_contracts/03_capture-real-contract-state/index.md)
- [Test with Vitest](../../02_testing/02_test-with-vitest/index.md)
- [Isolation and snapshots](../../02_testing/05_isolation-and-snapshots/index.md)
