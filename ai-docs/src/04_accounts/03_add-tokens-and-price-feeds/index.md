# Setting up tokens and price feeds

Use `tokens` to set up balances and allowances. Use `feeds` to control the answer and update time returned to an
oracle consumer.

To test stale prices in isolation, age a single feed. To test what happens when every deadline in the
application passes, move the devnet clock.

## Before you start

- See [Modules](../../08_modules/01_modules/index.md) for how devnet caches the deployment.
- Prices in the feed's own decimals: Chainlink's USD pairs use 8, so $3,000 is `3000_00000000n`.

## Declare tokens and feeds

The tokens below exist on both chains. The oracle only exists on `op`, so only that chain has a `feeds`
property. Feed answers use the decimals of the feed, independently of the token.

Add the [`tokens`](../../../reference/modules/tokens.md#tokens) and
[`feeds`](../../../reference/modules/feeds.md#feeds) modules, each with the chains it installs on:

```ts
// test/devnet.ts
import { defineDevnet, ethereum, opStack } from "devnet"
import { feeds } from "devnet/modules/feeds"
import { tokens } from "devnet/modules/tokens"

export const Local = defineDevnet({
  chains: { l1: ethereum(), op: opStack({ parent: "l1" }) },
  modules: [
    tokens({ chains: ["l1", "op"], tokens: { USDC: { decimals: 6 }, DAI: { decimals: 18 } } }),
    feeds({ chains: ["op"], feeds: { "ETH/USD": { decimals: 8, answer: 3000_00000000n } } })
  ]
})
```

Each token is a mock: Solady's ERC-20 with EIP-2612 `permit` and open `mint` and `burn`. Its name and symbol are
the key unless you pass `name` and `symbol`.

Each feed is a mock `AggregatorV3Interface`. Its description is the key unless you pass `description`.

## Find the token addresses

Tokens are deployed with CREATE2, so a token's address depends only on its key, name, symbol and decimals:

```ts
// test/addresses.ts
import { createDevnet } from "devnet"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)

devnet.l1.tokens.USDC.address // => "0x0eb7915C99D8CC98a4c190eE9e181DF8a6fC3cff"
devnet.op.tokens.USDC.address // => "0x0eb7915C99D8CC98a4c190eE9e181DF8a6fC3cff"
devnet.op.tokens.decimals // => { USDC: 6, DAI: 18 }
```

Adding another module, or reordering them, never moves a token. Each token is also a labelled contract, so
`devnet.op.contracts.USDC` is the same viem contract as `devnet.op.tokens.USDC`.

## Set balances and allowances

`fund` sets each balance exactly and `approve` sets allowances, both by writing storage:

```ts
// test/balances.ts
import { createDevnet } from "devnet"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)
const { tokens } = devnet.op
const alice = await devnet.accounts.derive("tokens: alice")
const bob = await devnet.accounts.derive("tokens: bob")

await tokens.fund(alice.address, { USDC: tokens.units("USDC", "100"), DAI: tokens.units("DAI", "1.5") })
await tokens.balances(alice.address) // => { USDC: 100000000n, DAI: 1500000000000000000n }
await tokens.USDC.read.totalSupply() // => 100000000n

await tokens.approve(alice.address, bob.address, { USDC: tokens.units("USDC", "10") })
await tokens.USDC.read.allowance([alice.address, bob.address]) // => 10000000n
```

`units` converts a decimal string with the token's decimals. On a mock, `fund` also moves `totalSupply` by the
same amount, so supply stays the sum of balances.

## Send token transactions

`transfer`, `mint` and `burn` send real transactions, for tests that watch `Transfer` events:

```ts
// test/transfers.ts
import { createDevnet } from "devnet"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)
const { tokens } = devnet.op
const alice = await devnet.accounts.derive("transfers: alice")
const bob = await devnet.accounts.derive("transfers: bob")

await tokens.fund(alice.address, { USDC: tokens.units("USDC", "100") })
await tokens.transfer(alice, bob.address, { USDC: tokens.units("USDC", "40") })
await tokens.mint(bob.address, { DAI: tokens.units("DAI", "1") })

await tokens.balances(bob.address) // => { USDC: 40000000n, DAI: 1000000000000000000n }
```

`transfer` signs with a local account. Given an address instead, it impersonates it, lends it ether for gas and
sets the balance back afterwards.

## Adopt an existing token

Pass `address` instead of `decimals` to use a token already on the chain, such as one on a fork or in [captured state](../../05_contracts/03_capture-real-contract-state/index.md):

```ts
// test/adopted.ts
import { defineDevnet, ethereum, fork } from "devnet"
import { tokens } from "devnet/modules/tokens"

export const Forked = defineDevnet({
  chains: { l1: ethereum({ source: fork({ url: process.env.ETH_RPC!, blockNumber: 21_000_000n }) }) },
  modules: [tokens({ chains: ["l1"], tokens: { USDC: { address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" } } })]
})
```

Its decimals are read from the token when you omit them. The same helpers work on it: `fund` uses devnet's
[funding strategies](../02_fund-accounts-and-tokens/index.md#give-an-address-a-token-balance) and leaves `totalSupply`
alone, and `mint` and `burn` fund the balance up or down instead of sending a transaction.

## Set a price

`setPrice` starts a new round at the answer, updated at the current chain time, without a transaction:

```ts
// test/prices.ts
import { createDevnet } from "devnet"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)
const { feeds } = devnet.op

await feeds.setPrice("ETH/USD", 2500_00000000n)
await feeds.read("ETH/USD")
// => { roundId: 2n, answer: 250000000000n, startedAt: 1767225624n, updatedAt: 1767225624n }

const [, answer] = await feeds["ETH/USD"].read.latestRoundData()
answer // => 250000000000n
```

Code under test reads the feed through `latestRoundData`, as it reads a real Chainlink feed.

`setPrice(pair, answer, { emit: true })` sends `setAnswer` instead, so the feed emits `AnswerUpdated` and a
block is mined. `{ age: "1 hour" }` dates the new round in the past.

## Make a feed stale

Feeds are dated in chain time, never the wall clock. They go stale when the devnet clock advances, as they do on
mainnet:

```ts
// test/staleness.ts
import { createDevnet } from "devnet"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)
const { feeds } = devnet.op
const age = async () => (await devnet.op.client.getBlock()).timestamp - (await feeds.read("ETH/USD")).updatedAt

await feeds.touch("ETH/USD")
await age() // => 0n

await devnet.clock.advance("2 hours")
await age() // => 7200n

await feeds.stale("ETH/USD", "1 day")
await age() // => 86400n
```

`touch` marks the feed updated now. `stale` marks it last updated the given time ago, without moving the clock.

## Pause a feed

`pause` makes `latestRoundData` revert with `FeedPaused` until `resume`, to test how your code handles a broken
oracle:

```ts
// test/paused.ts
import { createDevnet } from "devnet"
import assert from "node:assert/strict"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)
const { feeds } = devnet.op

await feeds.pause("ETH/USD")
await assert.rejects(feeds["ETH/USD"].read.latestRoundData(), { name: "ContractFunctionExecutionError" })
await feeds.resume("ETH/USD")
```

## Stand in for a real feed

Give a feed the `address` of a real one, and code that reads that address on a fork or captured state gets a
price the test controls. `sequencer` adds an L2 sequencer-uptime feed:

```ts
// test/overlay.ts
import { defineDevnet, opStack } from "devnet"
import { feeds } from "devnet/modules/feeds"

export const Overlaid = defineDevnet({
  chains: { op: opStack() },
  modules: [
    feeds({
      chains: ["op"],
      feeds: {
        "ETH/USD": { decimals: 8, answer: 3000_00000000n, address: "0x13e3Ee699D1909E989722E753853AE30b17e08c5" }
      },
      sequencer: { status: "up", address: "0x371EAD81c9102C9BF4874A9075FFFf170F2Ee389" }
    })
  ]
})
```

The feed's code and storage are written at the address. `setSequencer("down")` reports the sequencer down from
now; `since` dates the change.

## Configuration options

| Module   | Option                                  | Effect                                               |
| -------- | --------------------------------------- | ---------------------------------------------------- |
| `tokens` | `tokens.<key>.decimals`                 | Deploys a mock with these decimals                   |
| `tokens` | `tokens.<key>.name`, `symbol`           | The mock's name and symbol, the key by default       |
| `tokens` | `tokens.<key>.address`                  | Adopts the token at this address                     |
| `feeds`  | `feeds.<pair>.decimals`, `answer`       | The feed's decimals and first answer                 |
| `feeds`  | `feeds.<pair>.description`              | At most 31 bytes, the key by default                 |
| `feeds`  | `feeds.<pair>.address`                  | Writes the feed at this address instead of deploying |
| `feeds`  | `sequencer.status`, `sequencer.address` | Adds a sequencer-uptime feed, `"up"` by default      |

See the [`tokens` helpers](../../../reference/modules/tokens.md#api) and the [`feeds` helpers](../../../reference/modules/feeds.md#api) for every signature.

## Common errors

### `tokens cannot have a token named "fund"`

Token keys share the namespace of the helpers: `fund`, `approve`, `transfer`, `mint`, `burn`, `balances`,
`units` and `decimals`. Feed keys cannot be `setPrice`, `touch`, `stale`, `pause`, `resume`, `read`,
`setSequencer` or `sequencer`. Rename the key and set `name` or `description`.

### `InvalidAddressError` from `fund` or `approve`

The holder address has mixed case that is not a valid checksum. Pass a checksummed or all-lowercase address, or
wrap it in viem's `getAddress`.

### Code under test rejects a price as stale

The test advanced the clock past the protocol's heartbeat. Call `touch` after `devnet.clock.advance`, or set the
price again.

## Related guides

- [Fund accounts and tokens](../02_fund-accounts-and-tokens/index.md)
- [Use canonical contracts](../../05_contracts/02_use-canonical-contracts/index.md)
- [Capture real contract state](../../05_contracts/03_capture-real-contract-state/index.md)
- [Write your own module](https://github.com/envoy1084/devnet/tree/main/examples/custom-module)
