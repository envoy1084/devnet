# devnet/effect/Assert

The assertions of `devnet/assert` as effects on a chain: the same names and checks, with the chain instead of a
client. A failed assertion is a defect carrying `DevnetAssertionError` (a test that asserts wrongly is broken, not
recoverable); RPC failures stay typed `DevnetError`s. A call, transaction or operation may be an effect: it runs
first, and a failure other than a revert is passed on unchanged.

**Example** (A custom error and an event)

```ts
import { Assert } from "devnet/effect"
import { Effect } from "effect"

const test = Effect.gen(function*() {
  yield* Assert.revertWithCustomError(l1, vault.read.withdraw([100n]), vault, "Insufficient")
  yield* Assert.emit(l1, l1.send({ to: vault.address, data }), vault, "Deposited")
})
```

```ts
import { Assert } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Assertions](#assertions)

## Assertions

### balancesHaveChanged

Since 0.0.1. Stability: unstable.

Asserts each address's ether balance changed by exactly `amount` in the transaction.

```ts
declare function balancesHaveChanged(
  chain: Chain.Handle<string, any>,
  tx: Tx,
  changes: ReadonlyArray<{ readonly address: Address; readonly amount: bigint }>,
  options?: { readonly includeFee?: boolean | undefined }
): Effect.Effect<void, DevnetError.DevnetError>
```

### emit

Since 0.0.1. Stability: unstable.

Asserts the transaction emitted the event (from `contract.address`, when given).

```ts
declare function emit<const abi extends Abi, name extends ContractEventName<abi>>(
  chain: Chain.Handle<string, any>,
  tx: Tx,
  contract: { readonly abi: abi; readonly address?: Address | undefined },
  eventName: name
): Effect.Effect<void, DevnetError.DevnetError>
```

### emitWithArgs

Since 0.0.1. Stability: unstable.

Asserts the transaction emitted the event with these arguments, by name or by position.

```ts
declare function emitWithArgs<const abi extends Abi, name extends ContractEventName<abi>>(
  chain: Chain.Handle<string, any>,
  tx: Tx,
  contract: { readonly abi: abi; readonly address?: Address | undefined },
  eventName: name,
  args:
    | Partial<{ readonly [K in keyof Promises.EventArgs<abi, name>]: Promises.Arg<Promises.EventArgs<abi, name>[K]> }>
    | ReadonlyArray<unknown>
): Effect.Effect<void, DevnetError.DevnetError>
```

### erc20AllowanceIs

Since 0.0.1. Stability: unstable.

Asserts `owner`'s ERC-20 allowance for `spender` is exactly `amount`.

```ts
declare function erc20AllowanceIs(
  chain: Chain.Handle<string, any>,
  token: Address | { readonly address: Address },
  owner: Address,
  spender: Address,
  amount: bigint
): Effect.Effect<void, DevnetError.DevnetError>
```

### erc20BalancesHaveChanged

Since 0.0.1. Stability: unstable.

Asserts each address's ERC-20 balance changed by exactly `amount` in the transaction.

```ts
declare function erc20BalancesHaveChanged(
  chain: Chain.Handle<string, any>,
  tx: Tx,
  token: Address | { readonly address: Address },
  changes: ReadonlyArray<{ readonly address: Address; readonly amount: bigint }>
): Effect.Effect<void, DevnetError.DevnetError>
```

### revert

Since 0.0.1. Stability: unstable.

Asserts the call reverts, and returns its decoded revert.

```ts
declare function revert(
  chain: Chain.Handle<string, any>,
  call: Call
): Effect.Effect<DecodedRevert, DevnetError.DevnetError>
```

### revertWith

Since 0.0.1. Stability: unstable.

Asserts the call reverts with `Error(string)` and exactly `reason`.

```ts
declare function revertWith(
  chain: Chain.Handle<string, any>,
  call: Call,
  reason: string
): Effect.Effect<void, DevnetError.DevnetError>
```

### revertWithCustomError

Since 0.0.1. Stability: unstable.

Asserts the call reverts with the contract's custom error `errorName`.

```ts
declare function revertWithCustomError<const abi extends Abi, name extends ContractErrorName<abi>>(
  chain: Chain.Handle<string, any>,
  call: Call,
  contract: { readonly abi: abi },
  errorName: name
): Effect.Effect<void, DevnetError.DevnetError>
```

### revertWithCustomErrorWithArgs

Since 0.0.1. Stability: unstable.

Asserts the call reverts with the custom error `errorName` and these arguments (each a value or a predicate).

```ts
declare function revertWithCustomErrorWithArgs<const abi extends Abi, name extends ContractErrorName<abi>>(
  chain: Chain.Handle<string, any>,
  call: Call,
  contract: { readonly abi: abi },
  errorName: name,
  args: Promises.ArgsTuple<ContractErrorArgs<abi, name>>
): Effect.Effect<void, DevnetError.DevnetError>
```

### userOpEmitted

Since 0.0.1. Stability: unstable.

Asserts the user operation's own execution emitted the event, with these arguments when given.

```ts
declare function userOpEmitted<const abi extends Abi, name extends ContractEventName<abi>>(
  chain: Chain.Handle<string, any>,
  op: Op,
  contract: { readonly abi: abi; readonly address?: Address | undefined },
  eventName: name,
  args?:
    | Partial<{ readonly [K in keyof Promises.EventArgs<abi, name>]: Promises.Arg<Promises.EventArgs<abi, name>[K]> }>
    | undefined
): Effect.Effect<void, DevnetError.DevnetError>
```

### userOpReverted

Since 0.0.1. Stability: unstable.

Asserts the user operation was included and its call reverted; returns the revert, decoded.

```ts
declare function userOpReverted(
  chain: Chain.Handle<string, any>,
  op: Op
): Effect.Effect<DecodedRevert, DevnetError.DevnetError>
```

### userOpRevertedWith

Since 0.0.1. Stability: unstable.

Asserts the user operation's call reverted with `Error(string)` and exactly `reason`.

```ts
declare function userOpRevertedWith(
  chain: Chain.Handle<string, any>,
  op: Op,
  reason: string
): Effect.Effect<void, DevnetError.DevnetError>
```

### userOpRevertedWithCustomError

Since 0.0.1. Stability: unstable.

Asserts the user operation's call reverted with the contract's custom error `errorName`.

```ts
declare function userOpRevertedWithCustomError<const abi extends Abi, name extends ContractErrorName<abi>>(
  chain: Chain.Handle<string, any>,
  op: Op,
  contract: { readonly abi: abi },
  errorName: name
): Effect.Effect<void, DevnetError.DevnetError>
```

### userOpSponsored

Since 0.0.1. Stability: unstable.

Asserts a paymaster paid for the user operation (`paymaster`, when given).

```ts
declare function userOpSponsored(
  chain: Chain.Handle<string, any>,
  op: Op,
  paymaster?: Address
): Effect.Effect<void, DevnetError.DevnetError>
```

### userOpSucceeded

Since 0.0.1. Stability: unstable.

Asserts the user operation was included and its call succeeded; returns its outcome.

```ts
declare function userOpSucceeded(
  chain: Chain.Handle<string, any>,
  op: Op,
  options?: { readonly entryPoint?: Address | undefined }
): Effect.Effect<Promises.UserOpOutcome, DevnetError.DevnetError>
```
