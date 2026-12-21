# devnet/viem/actions/send

`send`: one call that sends a transaction, waits for it without polling, and decodes a revert down to the call
that failed.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions) · [Models](#models)

## Actions

### send

Since 0.0.1. Stability: unstable.

Sends a transaction and returns its receipt, throwing `TransactionRevertedError` when it reverts.

**Details**

The transaction is sent with `eth_sendRawTransactionSync` (local accounts) or `eth_sendTransactionSync`
(impersonated and unlocked addresses), so the receipt comes back in the same request, without polling. On a
revert, the transaction is traced and the deepest failing call is decoded with the client's ABI registry, so the
error names the contract, the function and the custom error that actually reverted, not just the outer call.
A request without fees tips the node's own tip (its gas price over the pending base fee) and caps the fee at
twice the pending base fee plus that tip, so it works on chains with L2-like fees; fees you pass are kept.

**Gotchas**

In manual mining mode nothing mines the transaction: pass `mine: "now"`, or `send` throws `DevnetActionError`
with kind `"NotMined"` after `timeout`. The gas is viem's estimate: a transaction that reverts fails the estimate,
with viem's error, before it is sent, so pass `gas` to send one that reverts. anvil can also estimate too low for
code that branches on `gasleft()`.

```ts
declare function send(client: Client, parameters: SendParameters): Promise<SendReturnType>
```

**Example** (Sending and reading the revert)

```ts
import { send, TransactionRevertedError } from "devnet/viem"

try {
  await send(client, { to: vault, data })
} catch (error) {
  if (error instanceof TransactionRevertedError) console.log(error.frame?.errorName)
}
```

## Models

### SendParameters

Since 0.0.1. Stability: unstable.

The transaction `send` sends: a local account signs it, an address (impersonated or unlocked) has the node sign
it.

```ts
type SendParameters = Omit<TransactionRequest, "from"> & {
  readonly account?: Account | Address | undefined
  readonly mine?: "auto" | "now" | undefined
  readonly timeout?: number | undefined
}
```

**Members**

- `account`: The sender; the client's account by default.
- `mine`: `"auto"` (the default) waits for the node to mine the transaction; `"now"` mines a block for it, which is the
  only way to send in manual mining mode.
- `timeout`: How long `"auto"` waits for the transaction to be mined, in milliseconds: 10 000 by default.

### SendReturnType

Since 0.0.1. Stability: unstable.

The outcome of `send`.

```ts
interface SendReturnType {
  readonly hash: Hash
  readonly receipt: TransactionReceipt
}
```
