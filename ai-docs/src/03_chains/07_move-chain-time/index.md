# Controlling block timestamps

Use `advance` to test a duration, such as a withdrawal delay. Use `warp` when the contract stores a specific
timestamp and you need to test the exact boundary.

If the transaction itself must land at that timestamp, set `mine: false`. Otherwise the move mines a block and
the transaction lands in a later block.

## Before you start

- devnet and anvil 1.10.1 installed. See [Installation](../../01_devnet/01_installation/index.md).
- A declaration with at least one chain. See [Declare chains](../01_declare-chains/index.md).

## Reading the initial timestamp

Read the current block before setting a deadline. Deploying a contract or running setup may already have
advanced the chain beyond its genesis timestamp.

Chain time moves only with blocks. Every fresh chain starts at 2026-01-01T00:00:00Z (timestamp `1767225600`) and
each block adds the chain's interval, whatever the wall clock says. Block `n` is at the start plus `n`
intervals.

| Family                   | Seconds per block |
| ------------------------ | ----------------- |
| `ethereum`               | 12                |
| `opStack`, `base`        | 2                 |
| `tempo`, `monad`, `celo` | 1                 |

`timestampInterval` on a chain sets another interval, such as `ethereum({ timestampInterval: 2 })`, and
`"wall-clock"` lets anvil stamp blocks with the real time. See [The devnet clock](../06_the-devnet-clock/index.md) for why time works this way.

## Start at the wall clock

Set `genesisTimestamp: "now"` when the code under test compares times with the wall clock, such as a
`validUntil` that must not be in the past:

```ts
// now.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"

await using devnet = await createDevnet(defineDevnet({ genesisTimestamp: "now", chains: { l1: ethereum() } }))

const start = await devnet.clock.now()
console.log(new Date(Number(start) * 1000).toISOString())
```

```text
2026-12-10T09:30:00.000Z
```

devnet reads the wall clock once, when the devnet starts, and every fresh chain starts there. After that, time
moves with blocks as before. Setup modules run on every start, because a cached layer would bring back the time
it was recorded at. A `genesisTimestamp` in seconds pins every fresh chain to that time instead.

## Advance every chain

`devnet.clock.advance` mines one block on every chain at one shared timestamp, and returns it:

```ts
// advance.ts
import { createDevnet, defineDevnet, ethereum, opStack } from "devnet"

await using devnet = await createDevnet(
  defineDevnet({ chains: { l1: ethereum(), op: opStack({ parent: "l1" }) } })
)

await devnet.op.mine({ blocks: 5 })
console.log(await devnet.clock.now(), await devnet.clock.now({ chain: "op" }))

const later = await devnet.clock.advance("1 day")
console.log(later, await devnet.clock.now(), await devnet.clock.now({ chain: "op" }))
```

```text
1767225600n 1767225610n
1767312010n 1767312010n 1767312010n
```

`advance` starts from the latest timestamp of all chains, here `op`'s, and adds the duration. After it, every
chain is at the same timestamp.

Between moves, each chain advances by its own interval per block, so chains drift apart again as they mine. The
next `advance` or `warp` aligns them.

`mine({ blocks, interval })` spaces its blocks `interval` seconds apart on that chain only:
`devnet.op.mine({ blocks: 2, interval: 120 })` moves `op` 240 seconds. Later blocks use the chain's own interval
again.

The duration is a whole number of seconds, as a string (`"1 day"`, `"90 minutes"`) or any Effect `Duration`
input.

## Move one chain

`{ chain }` moves that chain alone, and the chain handle's `clock` does the same:

```ts
// one-chain.ts
import { createDevnet, defineDevnet, ethereum, opStack } from "devnet"

await using devnet = await createDevnet(
  defineDevnet({ chains: { l1: ethereum(), op: opStack({ parent: "l1" }) } })
)

const ahead = await devnet.clock.advance("2 minutes", { chain: "op" })
console.log(ahead, await devnet.clock.now({ chain: "l1" }))

await devnet.op.clock.warp(ahead + 60n)
console.log(await devnet.op.clock.now())
```

```text
1767225720n 1767225600n
1767225780n
```

`advance` with `chain` starts from that chain's latest timestamp, not the latest of all chains. The chain stays
ahead of the others until the next `advance` or `warp` without `chain`. Prefer moving every chain: a test that
compares times across chains then sees one time.

## Warp to a date

`devnet.clock.warp` mines one block on every chain at an exact time, a `Date` or a timestamp in seconds:

```ts
// warp.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))

await devnet.clock.warp(new Date("2027-01-01T00:00:00Z"))
console.log(await devnet.clock.now())
```

```text
1798761600n
```

A chain that is already at the target or past it fails the call with `ClockBackwards`. Chain time never goes
back, except through a snapshot.

## Set the next block's time without mining

`{ mine: false }` sets the timestamp of each chain's next block and mines nothing:

```ts
// next-block.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))

await devnet.clock.advance("1 hour", { mine: false })
console.log(await devnet.clock.now(), await devnet.clock.now({ at: "pending" }))
```

```text
1767225600n 1767229200n
```

Use it when the transaction under test must land in the first block after the deadline. `devnet.clock.now` reads
the latest block by default, the first declared chain unless `chain` names another, and the pending block with
`at: "pending"`.

## Check a future time without moving the clock

`devnet.op.simulateAt({ advance, calls })` runs calls as if in the next block at a chosen time, without mining
or changing state. `advance` is seconds after the latest block, and `at` an exact timestamp. Use it to ask what
a claim returns after a deadline without moving every chain and reverting. See
[`simulateAt`](../../../reference/viem/actions/simulateAt.md).

## Rewind time with snapshots

A revert rewinds time with the rest of the state:

```ts
// rewind.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))

const snapshot = await devnet.snapshot()
await devnet.clock.advance("30 days")
await devnet.revert(snapshot)
console.log(await devnet.clock.now())

await devnet.clock.advance("8 days")
await devnet.reset()
console.log(await devnet.clock.now())
```

```text
1767225600n
1767225600n
```

`revert` and `reset` also restore each chain's block interval, which anvil itself does not. A test isolated by a
snapshot can move time as far as it needs, and the next test starts at the baseline's time. See [Isolation and snapshots](../../02_testing/05_isolation-and-snapshots/index.md).

## Using Effect

[`ChainClock`](../../../reference/effect/ChainClock.md) has the same moves, with the declaration first:

```ts
// clock.ts
import { Chain, ChainClock, Devnet } from "devnet/effect"
import { DateTime, Effect } from "effect"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) }) {}

export const program = Effect.gen(function*() {
  const later = yield* ChainClock.advance(Local, "1 day")
  yield* ChainClock.warp(Local, later + 3600n)
  return yield* ChainClock.now(Local, { chain: "op" })
})

export const opAhead = Effect.gen(function*() {
  const op = yield* Devnet.chain(Local, "op")
  return yield* op.clock.advance("2 minutes")
})

export const ChainTime = ChainClock.layerFollowChain(Local)

export const today = DateTime.now.pipe(Effect.provide(ChainTime))
```

`ChainClock.layerFollowChain(Local)` provides an Effect `Clock` that reads chain time, so `DateTime.now` in the
code under test agrees with `block.timestamp`. Sleeps stay real, and it replaces `TestClock`, so tests that use
it run with `it.live`. `ChainClock.sync(Local)` reads every chain's timestamp again for that clock's synchronous
reads.

## Common errors

### `ClockBackwards`

`warp` targeted a time a chain has already reached. The error names the chain, its latest timestamp and the
target. Warp to a later time, or revert to a snapshot first.

### `InvalidConfig` at `by`

`advance` was given a duration that is not a whole number of seconds, or not positive, such as `"1500 millis"`.
Round it to whole seconds.

### `Unsupported` from `devnet.clock`

A chain runs on an engine without clock control, such as the real Tempo node or Nitro in Docker. Keep clock
moves to anvil-backed chains. See [Use Tempo chains](../04_use-tempo/index.md#run-the-real-tempo-node-in-docker).

### Chains show different timestamps

Each chain adds its own interval per block, so `op` (2 seconds) and `l1` (12 seconds) drift apart as they mine.
Call `devnet.clock.advance` or `warp` before a check that compares times across chains. devnet's error union
also has a `ClockDiverged` reason for a chain that is not at the time devnet set; this release does not raise
it.

## Related guides

- [The devnet clock](../06_the-devnet-clock/index.md)
- [Isolation and snapshots](../../02_testing/05_isolation-and-snapshots/index.md)
- [Relay OP Stack deposits and withdrawals](../../07_cross-chain/01_relay-op-stack-deposits-and-withdrawals/index.md): proven
  withdrawals wait out the 7-day delay with `devnet.clock.advance("8 days")`.
- [`ChainClock` reference](../../../reference/effect/ChainClock.md)
