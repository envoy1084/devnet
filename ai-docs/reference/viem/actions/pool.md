# devnet/viem/actions/pool

The transaction pool.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions) · [Models](#models)

## Actions

### clearTxpool

Since 0.0.1. Stability: unstable.

Empties the transaction pool.

```ts
declare function clearTxpool(client: Client): Promise<void>
```

### dropAllTransactions

Since 0.0.1. Stability: unstable.

Removes every pending transaction.

```ts
declare function dropAllTransactions(client: Client): Promise<void>
```

### getTxpoolContentFrom

Since 0.0.1. Stability: unstable.

Returns the pending and queued transactions of one sender.

```ts
declare function getTxpoolContentFrom(
  client: Client,
  parameters: { readonly address: Address }
): Promise<TxpoolContentFrom>
```

### removePoolTransactions

Since 0.0.1. Stability: unstable.

Removes the pending transactions of one sender.

```ts
declare function removePoolTransactions(client: Client, parameters: { readonly sender: Address }): Promise<void>
```

## Models

### TxpoolContentFrom

Since 0.0.1. Stability: unstable.

The pending and queued transactions of one sender, by nonce.

```ts
interface TxpoolContentFrom {
  readonly pending: Readonly<Record<string, RpcTransaction>>
  readonly queued: Readonly<Record<string, RpcTransaction>>
}
```
