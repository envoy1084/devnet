# devnet/effect/Source

Where a chain's state starts from.

A chain starts `empty` (a fresh genesis at a pinned time), from a `genesis` file, from a saved `state`, or by
forking a live chain with `fork`, optionally with a saved state loaded on top. Fork URLs and headers usually
hold API keys, so a source keeps them `Redacted` and prints only their hosts.

```ts
import { Source } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Guards](#guards) · [Models](#models) · [Pattern matching](#pattern-matching)

## Constructors

### empty

Since 0.0.1. Stability: unstable.

Creates a source that starts a fresh chain.

```ts
declare function empty(
  options?: { readonly timestamp?: bigint | undefined; readonly number?: bigint | undefined }
): Empty
```

### fork

Since 0.0.1. Stability: unstable.

Creates a source that forks a live chain: at a block, after a transaction, or at the latest block; with a
saved state loaded on top when `state` is set.

**Details**

URLs and header values become `Redacted`; devnet passes them to anvil and redacts them from its output.

```ts
declare function fork(options: ForkOptions & { readonly state?: State | string | undefined }): Fork
```

**Example** (Printing a fork without its key)

```ts
import { Source } from "devnet/effect"

const source = Source.fork({ url: "https://eth-mainnet.g.alchemy.com/v2/KEY0123456789", blockNumber: BigInt(1) })
source.toJSON().urls // => ["https://eth-mainnet.g.alchemy.com"]
```

### genesis

Since 0.0.1. Stability: unstable.

Creates a source that starts from a genesis file, or from a genesis object written to a file.

```ts
declare function genesis(genesis: { readonly path: string } | { readonly json: unknown }): Genesis
```

### state

Since 0.0.1. Stability: unstable.

Creates a source that starts from a saved state, loading it only unless `persist` says otherwise.

**Gotchas**

The chain keeps the state's head, its block number and timestamp: `genesisTimestamp`, on the devnet or in
`anvil.chain`, does not apply. For another time, write the state again at that time, or move the clock after the
start.

```ts
declare function state(
  path: string,
  options?: { readonly persist?: "load" | "loadAndDump" | { readonly interval: Seconds } | undefined }
): State
```

## Guards

### isFork

Since 0.0.1. Stability: unstable.

Checks whether a source forks a live chain.

```ts
declare function isFork(u: unknown): u is Fork
```

### isSource

Since 0.0.1. Stability: unstable.

Checks whether a value is a `Source`.

```ts
declare function isSource(u: unknown): u is Source
```

## Models

### Empty

Since 0.0.1. Stability: unstable.

A fresh chain from anvil's genesis, at `timestamp` (devnet pins one by default) and block `number`.

```ts
interface Empty extends Base {
  readonly _tag: "Empty"
  readonly timestamp: bigint | undefined
  readonly number: bigint | undefined
}
```

### Fork

Since 0.0.1. Stability: unstable.

A fork of a live chain, with a saved state loaded on top when `state` is set.

```ts
interface Fork extends Base {
  readonly _tag: "Fork"
  readonly urls: ReadonlyArray<Redacted.Redacted<string>>
  readonly blockNumber: bigint | undefined
  readonly transactionHash: Hex | undefined
  readonly chainId: number | undefined
  readonly headers: Readonly<Record<string, Redacted.Redacted<string>>>
  readonly options: Omit<ForkOptions, "url" | "headers" | "blockNumber" | "transactionHash" | "chainId">
  readonly state: State | undefined
}
```

**Members**

- `urls`: URLs as `Redacted`, used round-robin.
- `options`: The other fork options, such as `timeout` and `rateLimit`.

### Genesis

Since 0.0.1. Stability: unstable.

A chain from a genesis file, or from a genesis object devnet writes to a file.

```ts
interface Genesis extends Base {
  readonly _tag: "Genesis"
  readonly genesis: { readonly path: string } | { readonly json: unknown }
}
```

### Source

Since 0.0.1. Stability: unstable.

Where a chain's state starts from.

```ts
type Source = Empty | Genesis | State | Fork
```

### State

Since 0.0.1. Stability: unstable.

A chain from a saved state. `load` only loads it; `loadAndDump` also writes it back on exit; an interval also
writes it periodically. A `.json.gz` file is decompressed first.

```ts
interface State extends Base {
  readonly _tag: "State"
  readonly path: string
  readonly persist: "load" | "loadAndDump" | { readonly interval: Seconds }
}
```

## Pattern matching

### match

Since 0.0.1. Stability: unstable.

Handles each kind of source.

```ts
declare function match<A>(
  cases: {
    readonly onEmpty: (source: Empty) => A
    readonly onGenesis: (source: Genesis) => A
    readonly onState: (source: State) => A
    readonly onFork: (source: Fork) => A
  }
): (self: Source) => A
declare function match<A>(
  self: Source,
  cases: {
    readonly onEmpty: (source: Empty) => A
    readonly onGenesis: (source: Genesis) => A
    readonly onState: (source: State) => A
    readonly onFork: (source: Fork) => A
  }
): A
```
