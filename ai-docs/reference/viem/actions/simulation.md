# devnet/viem/actions/simulation

Simulation: run transactions against the chain without mining them.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions) · [Models](#models)

## Actions

### callBundle

Since 0.0.1. Stability: unstable.

Simulates signed transactions as a Flashbots-style bundle in block `blockNumber`, on the state of `stateBlock`
(`"latest"` by default).

```ts
declare function callBundle(
  client: Client,
  parameters: {
    readonly transactions: ReadonlyArray<Hex>
    readonly blockNumber: bigint
    readonly stateBlock?: BlockTag | bigint | undefined
    readonly timestamp?: bigint | undefined
  }
): Promise<CallBundleResult>
```

### callMany

Since 0.0.1. Stability: unstable.

Runs bundles of calls in order, each seeing the state the previous calls left, and returns one result per call.

**Details**

`context` picks the starting state: a block and, optionally, how many of its transactions to apply first.
`stateOverride` is in RPC form (hex quantities).

```ts
declare function callMany(
  client: Client,
  parameters: {
    readonly bundles: ReadonlyArray<{ readonly transactions: ReadonlyArray<TransactionRequest> }>
    readonly context?: {
      readonly block?: BlockTag | bigint | undefined
      readonly transactionIndex?: number | undefined
    }
    readonly stateOverride?: RpcStateOverride | undefined
  }
): Promise<ReadonlyArray<ReadonlyArray<CallManyResult>>>
```

## Models

### CallBundleResult

Since 0.0.1. Stability: unstable.

The outcome of `callBundle`.

```ts
interface CallBundleResult {
  readonly bundleHash: Hash
  readonly bundleGasPrice: bigint
  readonly coinbaseDiff: bigint
  readonly ethSentToCoinbase: bigint
  readonly gasFees: bigint
  readonly totalGasUsed: bigint
  readonly stateBlockNumber: bigint
  readonly results: ReadonlyArray<CallBundleTransactionResult>
}
```

### CallBundleTransactionResult

Since 0.0.1. Stability: unstable.

The outcome of one transaction of `callBundle`.

```ts
interface CallBundleTransactionResult {
  readonly txHash: Hash
  readonly fromAddress: Address
  readonly toAddress: Address | null
  readonly gasUsed: bigint
  readonly gasPrice: bigint
  readonly gasFees: bigint
  readonly coinbaseDiff: bigint
  readonly ethSentToCoinbase: bigint
  readonly value?: Hex | undefined
  readonly revert?: string | undefined
  readonly error?: string | undefined
}
```

### CallManyResult

Since 0.0.1. Stability: unstable.

The outcome of one call of `callMany`: its return data, or the reason it failed.

```ts
interface CallManyResult {
  readonly value?: Hex | undefined
  readonly error?: string | undefined
}
```
