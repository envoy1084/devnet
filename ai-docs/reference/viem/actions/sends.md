# devnet/viem/actions/sends

Sends the node signs, or that viem has no action for.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions) · [Models](#models)

## Actions

### resend

Since 0.0.1. Stability: unstable.

Replaces a pending transaction, found by its sender and nonce, with one at a new gas price and limit, and returns
the new hash.

**Gotchas**

`request.nonce` is required: anvil finds the pending transaction by it.

```ts
declare function resend(
  client: Client,
  parameters: {
    readonly request: NodeSignedTransactionRequest & { readonly nonce: number }
    readonly gasPrice?: bigint | undefined
    readonly gas?: bigint | undefined
  }
): Promise<Hash>
```

### sendRawTransactionConditional

Since 0.0.1. Stability: unstable.

Sends a signed transaction that the node should accept only when `conditions` hold, and returns its hash.

**Gotchas**

anvil 1.10.1 parses the conditions but does not check them: the transaction is sent as by
`eth_sendRawTransaction`. Test the conditional path against a node that enforces EIP-7796.

```ts
declare function sendRawTransactionConditional(
  client: Client,
  parameters: { readonly serializedTransaction: Hex; readonly conditions: TransactionConditions }
): Promise<Hash>
```

### sendTransactionSync

Since 0.0.1. Stability: unstable.

Sends a transaction the node signs and returns its receipt once mined, in one request.

**When to use**

Use when the sender is impersonated or unlocked: viem's own `sendTransactionSync` polls for their receipts. For local
accounts, viem's `sendTransactionSync` already takes the one-request path.

```ts
declare function sendTransactionSync(
  client: Client,
  transaction: NodeSignedTransactionRequest
): Promise<TransactionReceipt>
```

## Models

### NodeSignedTransactionRequest

Since 0.0.1. Stability: unstable.

A transaction for the node to sign: `from` must be impersonated or one of the node's unlocked accounts.

```ts
type NodeSignedTransactionRequest = TransactionRequest & { readonly from: Address }
```

### TransactionConditions

Since 0.0.1. Stability: unstable.

The conditions of `eth_sendRawTransactionConditional` (EIP-7796): the transaction is rejected unless they hold.

```ts
interface TransactionConditions {
  readonly knownAccounts?: Readonly<Record<Address, Hash | Readonly<Record<Hash, Hash>>>> | undefined
  readonly blockNumberMin?: bigint | undefined
  readonly blockNumberMax?: bigint | undefined
  readonly timestampMin?: bigint | undefined
  readonly timestampMax?: bigint | undefined
}
```

**Members**

- `knownAccounts`: Storage roots, or individual slots, that the accounts must have.
