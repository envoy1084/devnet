# devnet/modules/feeds

Chainlink price feeds for tests: `AggregatorV3Interface` mocks whose price, freshness and pause state are set by
writing their storage, so updates mine no block and time does not move.

Each feed is a `MockAggregator` (its storage layout is in its source and below). Updated times are chain time,
never the wall clock: feeds start at the time of the setup, go stale when a test advances the devnet clock, as on
mainnet, and `touch` makes them fresh again. A feed can also sit at a real feed's address (`address`), so code that
reads that address on a fork or captured state gets a price the test controls.

| Slot | Content                                                                    |
| ---- | -------------------------------------------------------------------------- |
| 0    | `int256 answer`                                                            |
| 1    | `uint256 updatedAt`                                                        |
| 2    | `uint256 startedAt`                                                        |
| 3    | `uint80 roundId` (bits 0–79), `uint8 decimals` (80–87), `bool paused` (88) |
| 4    | `string description` (at most 31 bytes)                                    |

```ts
import { … } from "devnet/modules/feeds"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constants](#constants) · [Constructors](#constructors) · [Models](#models)

## Constants

### mockAggregatorAbi

Since 0.0.1. Stability: unstable.

The ABI of the mock feeds.

```ts
declare const mockAggregatorAbi: typeof mockAggregator.abi
```

## Constructors

### feeds

Since 0.0.1. Stability: unstable.

Deploys Chainlink-compatible feeds on the chains it lists; each feed is under its pair key
(`devnet.op.feeds["ETH/USD"]`, and in `contracts`), with helpers that set prices and freshness without
transactions.

**Details**

`latestRoundData` returns `(roundId, answer, startedAt, updatedAt, roundId)`; `getRoundData` answers the current
round and reverts `NoDataPresent` for any other; `version()` is 4. Each `setPrice` starts a new round. With
`sequencer`, an uptime feed for L2 protocols is added, set with `setSequencer`.

**Gotchas**

Feeds are updated at the setup's chain time: a test that advances the clock sees them go stale, as on mainnet; call
`touch` to make one fresh. Keys cannot be helper names (`setPrice`, `touch`, …, `sequencer`).

```ts
declare function feeds<
  const Chains extends string,
  const F extends Readonly<Record<string, FeedSpec>>,
  const S extends SequencerSpec | undefined = undefined
>(
  options: { readonly chains: ReadonlyArray<Chains>; readonly feeds: F; readonly sequencer?: S }
): SetupModule.SetupModule<
  "feeds",
  Data<F, S>,
  Api<keyof F & string> & ([S] extends [undefined] ? {} : SequencerApi),
  never,
  Chains
>
```

**Example** (An ETH/USD feed)

```ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { feeds } from "devnet/modules/feeds"

const Local = defineDevnet({
  chains: { l1: ethereum() },
  modules: [feeds({ chains: ["l1"], feeds: { "ETH/USD": { decimals: 8, answer: 3000_00000000n } } })]
})
await using devnet = await createDevnet(Local)
await devnet.l1.feeds.setPrice("ETH/USD", 2500_00000000n)
await devnet.l1.feeds.stale("ETH/USD", "2 hours")
```

## Models

### Api

Since 0.0.1. Stability: unstable.

The helpers of `feeds`, on each chain it lists.

```ts
interface Api<P extends string> {
  readonly setPrice: (
    pair: P,
    answer: bigint,
    options?: { readonly age?: Duration.Input | undefined; readonly emit?: boolean | undefined }
  ) => Promise<void>
  readonly touch: (pair: P) => Promise<void>
  readonly stale: (pair: P, age: Duration.Input) => Promise<void>
  readonly pause: (pair: P) => Promise<void>
  readonly resume: (pair: P) => Promise<void>
  readonly read: (pair: P) => Promise<Round>
}
```

**Members**

- `setPrice`: Starts a new round at `answer`, updated now (or `age` ago), without a transaction; `emit` sends `setAnswer`
  instead, for tests that watch `AnswerUpdated` (that mines a block).
- `touch`: Marks the feed updated now (chain time).
- `stale`: Marks the feed last updated `age` ago.
- `pause`: Makes `latestRoundData` revert with `FeedPaused` until `resume`.
- `read`: The feed's current round.

### Data

Since 0.0.1. Stability: unstable.

What `feeds` leaves on a chain: each feed as a contract under its key, and the sequencer feed when declared.

```ts
type Data<F, S> =
  & { readonly [P in keyof F & string]: ContractRef.ContractRef<typeof mockAggregatorAbi, P> }
  & ([S] extends [undefined] ? {}
    : { readonly sequencer: ContractRef.ContractRef<typeof mockAggregatorAbi, "sequencer"> })
```

### FeedSpec

Since 0.0.1. Stability: unstable.

A feed: its decimals, first answer, description (the key by default, at most 31 bytes) and, to stand in for a real
feed, its address.

```ts
interface FeedSpec {
  readonly decimals: number
  readonly answer: bigint
  readonly description?: string | undefined
  readonly address?: Address | undefined
}
```

### Round

Since 0.0.1. Stability: unstable.

A feed's current round, as `latestRoundData` returns it.

```ts
interface Round {
  readonly roundId: bigint
  readonly answer: bigint
  readonly startedAt: bigint
  readonly updatedAt: bigint
}
```

### SequencerApi

Since 0.0.1. Stability: unstable.

The helper of a declared sequencer feed.

```ts
interface SequencerApi {
  readonly setSequencer: (
    status: "up" | "down",
    options?: { readonly since?: bigint | undefined }
  ) => Promise<void>
}
```

**Members**

- `setSequencer`: Sets the sequencer up or down, since `since` (chain time, now by default).

### SequencerSpec

Since 0.0.1. Stability: unstable.

An L2 sequencer-uptime feed (answer `0` when up, `1` when down), at `address` to stand in for the real one.

```ts
interface SequencerSpec {
  readonly address?: Address | undefined
  readonly status?: "up" | "down" | undefined
}
```
