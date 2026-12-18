# devnet/viem/actions/mining

Mining: blocks on demand, at exact times, and the mining mode.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions)

## Actions

### getIntervalMining

Since 0.0.1. Stability: unstable.

Returns the interval mining period in seconds, or `null` when interval mining is off.

```ts
declare function getIntervalMining(client: Client): Promise<number | null>
```

### getMiningPaused

Since 0.0.1. Stability: unstable.

Returns whether mining is paused.

```ts
declare function getMiningPaused(client: Client): Promise<boolean>
```

### mineAt

Since 0.0.1. Stability: unstable.

Mines one block at exactly `timestamp` (seconds).

```ts
declare function mineAt(client: Client, parameters: { readonly timestamp: bigint }): Promise<void>
```

### mineDetailed

Since 0.0.1. Stability: unstable.

Mines `blocks` blocks (1 by default), the first at `timestamp` when given, and returns them.

```ts
declare function mineDetailed(
  client: Client,
  parameters?: { readonly blocks?: number | undefined; readonly timestamp?: bigint | undefined }
): Promise<ReadonlyArray<Block>>
```

### setMiningPaused

Since 0.0.1. Stability: unstable.

Pauses or resumes every kind of mining.

```ts
declare function setMiningPaused(client: Client, parameters: { readonly paused: boolean }): Promise<void>
```
