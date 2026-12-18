# devnet/viem/actions/simulateAt

`simulateAt`: calls run at a future block time, without changing anything.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions) · [Models](#models)

## Actions

### simulateAt

Since 0.0.1. Stability: unstable.

Runs calls as if in the next block at a chosen time (`eth_simulateV1` with a block time override), without
mining, changing state or moving the clock.

**When to use**

Use to check what a contract does after a deadline or a lock expires, instead of moving every chain's clock and
reverting.

**Gotchas**

The time must be after the latest block's (`DevnetActionError` with kind `"InvalidParameters"` otherwise), since
`eth_simulateV1` only simulates blocks that follow it.

```ts
declare function simulateAt<const calls extends ReadonlyArray<unknown>>(
  client: Client,
  options: SimulateAtOptions<calls>
): Promise<SimulateAtResult<calls>>
```

**Example** (A lock checked an hour from now)

```ts
import { simulateAt } from "devnet/viem"

const [result] = await simulateAt(client, {
  advance: 3600n,
  calls: [{ to: lock, abi: lockAbi, functionName: "check" }]
})
```

## Models

### SimulateAtOptions

Since 0.0.1. Stability: unstable.

The calls of `simulateAt` and the time they run at: `at` (seconds), or `advance` seconds after the latest block;
by default, the time the next block would have.

```ts
type SimulateAtOptions<calls extends ReadonlyArray<unknown> = ReadonlyArray<unknown>> = {
  readonly calls: SimulateBlocksParameters<calls>["blocks"][number]["calls"]
  readonly at?: bigint | undefined
  readonly advance?: bigint | undefined
  readonly stateOverrides?: StateOverride | undefined
}
```

### SimulateAtResult

Since 0.0.1. Stability: unstable.

The result of each call of `simulateAt`, decoded with its ABI: `status`, and `result` or `error`.

```ts
type SimulateAtResult<calls extends ReadonlyArray<unknown> = ReadonlyArray<unknown>> = SimulateBlocksReturnType<
  calls
>[number]["calls"]
```
