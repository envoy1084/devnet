/**
 * @title Testing the age of a price
 *
 * Use the block timestamp when checking a price on chain. This example reads the same
 * round before and after the application's one hour freshness window.
 */
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { feeds } from "devnet/modules/feeds"
import assert from "node:assert/strict"

const Local = defineDevnet({
  chains: { mainnet: ethereum() },
  modules: [feeds({
    chains: ["mainnet"],
    feeds: { "ETH/USD": { decimals: 8, answer: 3_000_00000000n } }
  })]
})

await using devnet = await createDevnet(Local)
const { client, feeds: prices } = devnet.mainnet

const isFresh = async () => {
  const [, , , updatedAt] = await prices["ETH/USD"].read.latestRoundData()
  const block = await client.getBlock()
  return block.timestamp - updatedAt < 3_600n
}

// Start the window after setup, which may itself have mined blocks.
await prices.touch("ETH/USD")
assert.equal(await isFresh(), true)

// The price stays the same. Only the time at which we read it changes.
await devnet.clock.advance("1 hour")
assert.equal(await isFresh(), false)
