# The devnet clock

Use `devnet.clock` for time measured by a contract. For example, you can move past the expiry of a signature
without waiting for the same amount of time to pass in the test process.

Each chain has its own latest block. When you call `advance`, devnet uses the most recent timestamp across the
chains as the starting point.

```ts
// clock.ts
import { createDevnet, defineDevnet, ethereum, opStack } from "devnet"

await using devnet = await createDevnet(
  defineDevnet({ chains: { l1: ethereum(), op: opStack({ parent: "l1" }) } })
)

await devnet.clock.now() // => 1767225600n, 2026-01-01T00:00:00Z
await devnet.clock.advance("1 day") // => 1767312000n, one block on every chain
await devnet.clock.now({ chain: "op" }) // => 1767312000n
```

## Time moves with blocks

By default, every fresh chain starts at a pinned genesis time, 2026-01-01T00:00:00Z, and each block adds a fixed
interval: 12
seconds on an `ethereum` chain, 2 on an `opStack` chain. Block `n` is at the genesis time plus `n` intervals,
whatever
the date is and however long the test took. See the families table in
[Declarations and chains](../../01_devnet/04_declarations-and-chains/index.md#families).

A chain started from a state file keeps its head's time. A fork starts from its upstream block's time.

## Starting at the wall clock

`genesisTimestamp: "now"` in the declaration starts every fresh chain at the wall clock instead. devnet reads it
once,
when the devnet starts, so all chains share one genesis time, and a restarted chain starts there again. From
then on,
time moves with blocks as before.

The start is the only part that follows the wall clock:

- A revert or `reset` takes time back with the blocks, so a long test run falls behind the wall clock again.
- Setup modules run on every start and are never cached. A cached layer was recorded at an earlier wall clock, and
  loading it would take the chains back to that time.
- Workers attach to the running chains, and isolated copies start from the original's baseline, so both keep its
  time.

A `genesisTimestamp` in seconds pins every fresh chain to that time, cache included. A chain's own
`empty({ timestamp })` source wins over both.

## One clock for every chain

Between moves, each chain advances by its own interval. The devnet clock brings them together: `advance` and `warp`
mine one block on every chain at one shared timestamp.

```mermaid
flowchart LR
  A[l1 at +12 s] --> T["advance('1 minute')"]
  B[op at +2 s] --> T
  T --> C[l1 and op at +72 s]
```

`advance(by)` takes the latest timestamp of all chains, adds `by`, and mines there on every chain. In the
diagram, `l1`
is ahead at 12 seconds, so both chains land at 72 seconds.

The devnet clock moves every chain on purpose: a test that compares times across chains sees one time. Moving a
single chain is a deliberate choice, for a test that needs one chain ahead of the others, such as an L2 past its
challenge window while the L1 waits. Pass `{ chain }` to `advance` or `warp`, or use the chain's own `clock`, as in
`devnet.op.clock.advance("2 minutes")`. That chain stays ahead until the next move of every chain aligns them.

## The four calls

| Call             | What it does                                                                            |
| ---------------- | --------------------------------------------------------------------------------------- |
| `now({ chain })` | The latest block timestamp, in seconds, of a chain (the first declared one by default)  |
| `advance(by)`    | Mines one block on every chain, `by` after the latest chain, and returns that timestamp |
| `warp(to)`       | Mines one block on every chain at exactly `to`, a `Date` or seconds                     |
| `sync()`         | Reads every chain's latest timestamp again; it moves nothing                            |

`advance` and `warp` take `mine: false` to set the next block's timestamp without mining, and `chain` to move that
chain only. `sync` refreshes the
timestamps that synchronous reads return, such as the Effect `Clock` of
[`ChainClock.layerFollowChain`](../../../reference/effect/ChainClock.md#layerfollowchain).

`by` is a **span** of whole seconds ([`ChainClock.Span`](../../../reference/effect/ChainClock.md)): a string such as
`"1 day"` or `"90 minutes"`, an Effect `Duration` such as `Duration.hours(2)`, or an object such as `{ minutes:
5 }`. A
bare number is a type error, because Effect would read `60` as 60 milliseconds; from plain JavaScript it fails with
`InvalidConfig` and the form to write instead.

## The clock never goes back

anvil's block timestamps only increase. `warp` to a time that any chain has already reached fails with
`ClockBackwards`, naming the chain:

```text
[l1] chain l1 is already at 1767225600, past 1735689600
```

To go back in time, revert to a snapshot: a revert restores the blocks, and with them the time. See
[Isolation and snapshots](../../02_testing/05_isolation-and-snapshots/index.md).

## No wall clock

Apart from `genesisTimestamp: "now"`, nothing in the devnet reads the wall clock. Chain time stays put while
your test
waits, and the dev bundler checks validity windows on chain time. A chain declared with `timestampInterval:
"wall-clock"` gives that up and follows the
machine's clock, block by block.

The Playwright integration starts the page's clock at chain time and moves it with `advance` and `warp`. See
[Test a dApp with Playwright](../../02_testing/04_test-a-dapp-with-playwright/index.md).

## With Effect

The same calls are effects in [`ChainClock`](../../../reference/effect/ChainClock.md):

```ts
// clock-effect.ts
import { Chain, ChainClock, Devnet } from "devnet/effect"
import { Effect } from "effect"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }) {}

export const later = Effect.gen(function*() {
  yield* ChainClock.advance(Local, "1 day")
  return yield* ChainClock.now(Local)
})
```

## Related guides

- [Move chain time](../07_move-chain-time/index.md): deadlines, vesting and `simulateAt`.
- [Isolation and snapshots](../../02_testing/05_isolation-and-snapshots/index.md): how a revert rewinds time.
- [Test a dApp with Playwright](../../02_testing/04_test-a-dapp-with-playwright/index.md): the browser clock in step with the chain.
