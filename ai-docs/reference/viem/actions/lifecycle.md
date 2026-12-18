# devnet/viem/actions/lifecycle

Reorganisations, rollbacks and state dumps.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions)

## Actions

### dumpState

Since 0.0.1. Stability: unstable.

Returns the chain's state as gzipped JSON, with its historical states when `preserveHistorical` is set.

```ts
declare function dumpState(
  client: Client,
  parameters?: { readonly preserveHistorical?: boolean | undefined }
): Promise<Hex>
```

### reorg

Since 0.0.1. Stability: unstable.

Replaces the last `depth` blocks with new ones holding `transactions`, each a signed transaction or a request
the node signs, placed in the block at `block` (0 is the first new block).

```ts
declare function reorg(
  client: Client,
  parameters: {
    readonly depth: number
    readonly transactions?:
      | ReadonlyArray<{ readonly transaction: Hex | RpcTransactionRequest; readonly block: number }>
      | undefined
  }
): Promise<void>
```

### rollback

Since 0.0.1. Stability: unstable.

Removes the last `depth` blocks (1 by default).

```ts
declare function rollback(client: Client, parameters?: { readonly depth?: number | undefined }): Promise<void>
```
