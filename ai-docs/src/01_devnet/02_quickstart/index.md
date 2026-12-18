# Writing your first integration test

Suppose your application displays a warning when an oracle price is an hour old. You want to test the last second
that the price is valid and the first second that it is stale. You can do this in one test by advancing the chain
clock and reading the same round twice.

## Installing the dependencies

Use an ESM project with Node 24 and Anvil 1.10.1. See [installation](../01_installation/index.md) for the supported versions.
If you already have a Vitest project, keep its configuration and add the plugin below.

```sh
pnpm add -D devnet viem vitest
pnpm exec devnet doctor
```

## Declaring the feed

Give the feed the name your application uses. The `feeds` module deploys a contract with the Chainlink
`AggregatorV3Interface`. This lets your application read the answer and timestamp through a normal contract call.

```ts
// devnet.config.ts
import { defineDevnet, ethereum } from "devnet"
import { feeds } from "devnet/modules/feeds"

export default defineDevnet({
  chains: { l1: ethereum() },
  modules: [
    feeds({
      chains: ["l1"],
      feeds: { "ETH/USD": { decimals: 8, answer: 3_000_00000000n } }
    })
  ]
})
```

## Adding the Vitest plugin

The plugin starts one devnet for each worker. The test imports the same declaration to infer the type of
`l1.feeds`.

```ts
// vitest.config.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [devnet({ config: "./devnet.config.ts" })]
})
```

## Testing the boundary

In an existing application, import the function that decides whether to display the warning. Here the rule is a
comparison between two timestamps, both expressed in seconds.

```ts
// test/price.test.ts
import { devnetTest } from "devnet/vitest"
import { expect } from "vitest"
import Local from "../devnet.config.ts"

const test = devnetTest(Local)

const priceIsStale = (updatedAt: bigint, now: bigint) => now - updatedAt >= 3_600n

test("warns as soon as the price is an hour old", async ({ devnet, l1 }) => {
  // Anchor the round to the current block, after the deployment has finished.
  await l1.feeds.touch("ETH/USD")

  const showWarning = async () => {
    const [, , , updatedAt] = await l1.feeds["ETH/USD"].read.latestRoundData()
    const block = await l1.client.getBlock()
    return priceIsStale(updatedAt, block.timestamp)
  }

  await devnet.clock.advance("3599 seconds")
  expect(await showWarning()).toBe(false)

  await devnet.clock.advance("1 second")
  expect(await showWarning()).toBe(true)

  // Publishing a new round clears the warning without rewinding the clock.
  await l1.feeds.setPrice("ETH/USD", 2_950_00000000n)
  expect(await showWarning()).toBe(false)
})

test("reads the initial answer after a price change in another test", async ({ l1 }) => {
  const [, answer] = await l1.feeds["ETH/USD"].read.latestRoundData()
  expect(answer).toBe(3_000_00000000n)
})
```

Run the file in both its original order and a shuffled order.

```sh
pnpm exec vitest run test/price.test.ts
pnpm exec vitest run test/price.test.ts --sequence.shuffle --repeats 2
```

The first test crosses the boundary in two blocks. The second test sees the answer in the declaration, even if a
previous test changed it. The fixture restores the chain and the clock when a test ends.

## Using the same declaration in a script

Run [the standalone example](../01_price-feed.ts) with Node 24 from a project that has devnet installed.
It uses `await using` to stop the devnet when the script finishes.

For a browser test, see [using the Playwright fixtures](../../02_testing/04_test-a-dapp-with-playwright/index.md).
For a suite that already starts Anvil, see [migrating an existing suite](../../02_testing/01_migrate-an-existing-suite/index.md).
