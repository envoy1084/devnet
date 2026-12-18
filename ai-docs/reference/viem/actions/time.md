# devnet/viem/actions/time

Time: the node's clock and genesis time.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions)

## Actions

### getGenesisTime

Since 0.0.1. Stability: unstable.

Returns the genesis block's timestamp, in seconds.

```ts
declare function getGenesisTime(client: Client): Promise<bigint>
```

### getLastBlockWallTime

Since 0.0.1. Stability: unstable.

Returns when, on the wall clock, the last block was mined, in milliseconds.

```ts
declare function getLastBlockWallTime(client: Client): Promise<bigint>
```

### setTime

Since 0.0.1. Stability: unstable.

Sets the node's clock to `timestamp` (seconds) and returns the offset from the wall clock, in seconds.

```ts
declare function setTime(client: Client, parameters: { readonly timestamp: bigint }): Promise<bigint>
```
