# devnet/assert

Assertions for contract tests, without Effect and without a test framework: Hardhat's names
(`revertWithCustomError`, `emitWithArgs`, `balancesHaveChanged`, …) with the client first, plus ERC-20 and ERC-4337
user-operation assertions. A failed assertion throws `DevnetAssertionError`, with the decoded trace when one was
available; RPC failures throw as they are.

**Example** (A custom error and an event)

```ts
import { emitWithArgs, revertWithCustomErrorWithArgs } from "devnet/assert"

await revertWithCustomErrorWithArgs(client, vault.write.withdraw([100n]), vault, "Insufficient", [0n, 100n])
await emitWithArgs(client, vault.write.deposit([100n]), vault, "Deposited", { amount: 100n })
```

```ts
import { … } from "devnet/assert"
```

Since 0.0.1. Stability: unstable.

[API reference](README.md) · [Guides](../README.md) · [Assertions](#assertions) · [Errors](#errors) · [Models](#models) · [Utils](#utils)

## Assertions

### balancesHaveChanged

Since 0.0.1. Stability: unstable.

Asserts each address's ether balance changed by exactly `amount` in the transaction. Exact even when other
transactions share its block (from the `prestateTracer` diff); the sender's fee (gas, and the L1 fee on OP Stack
chains) is added back unless `includeFee`.

```ts
declare function balancesHaveChanged(
  client: Client,
  tx: TxLike,
  changes: ReadonlyArray<{ readonly address: Address; readonly amount: bigint }>,
  options?: { readonly includeFee?: boolean | undefined }
): Promise<void>
```

### emit

Since 0.0.1. Stability: unstable.

Asserts the transaction emitted the event (from `contract.address`, when given).

```ts
declare function emit<const abi extends Abi, name extends ContractEventName<abi>>(
  client: Client,
  tx: TxLike,
  contract: EventContract<abi>,
  eventName: name
): Promise<void>
```

### emitWithArgs

Since 0.0.1. Stability: unstable.

Asserts the transaction emitted the event with these arguments: by name (any subset) or by position, each a value
or a predicate. Any one matching log passes.

```ts
declare function emitWithArgs<const abi extends Abi, name extends ContractEventName<abi>>(
  client: Client,
  tx: TxLike,
  contract: EventContract<abi>,
  eventName: name,
  args: Partial<{ readonly [K in keyof EventArgs<abi, name>]: Arg<EventArgs<abi, name>[K]> }> | ReadonlyArray<unknown>
): Promise<void>
```

### erc20AllowanceIs

Since 0.0.1. Stability: unstable.

Asserts `owner`'s ERC-20 allowance for `spender` is exactly `amount`.

```ts
declare function erc20AllowanceIs(
  client: Client,
  token: Address | { readonly address: Address },
  owner: Address,
  spender: Address,
  amount: bigint
): Promise<void>
```

### erc20BalancesHaveChanged

Since 0.0.1. Stability: unstable.

Asserts each address's ERC-20 balance changed by exactly `amount` in the transaction, read from the block before
and the transaction's block: the transaction must be alone in its block (`MultipleTransactionsInBlockError`
otherwise).

```ts
declare function erc20BalancesHaveChanged(
  client: Client,
  tx: TxLike,
  token: Address | { readonly address: Address },
  changes: ReadonlyArray<{ readonly address: Address; readonly amount: bigint }>
): Promise<void>
```

### revert

Since 0.0.1. Stability: unstable.

Asserts the call reverts, and returns its decoded revert.

```ts
declare function revert(client: Client, call: CallLike): Promise<DecodedRevert>
```

### revertWith

Since 0.0.1. Stability: unstable.

Asserts the call reverts with `Error(string)` and exactly `reason`.

```ts
declare function revertWith(client: Client, call: CallLike, reason: string): Promise<void>
```

### revertWithCustomError

Since 0.0.1. Stability: unstable.

Asserts the call reverts with the contract's custom error `errorName`, from the contract or any call it made.

```ts
declare function revertWithCustomError<const abi extends Abi, name extends ContractErrorName<abi>>(
  client: Client,
  call: CallLike,
  contract: { readonly abi: abi },
  errorName: name
): Promise<void>
```

### revertWithCustomErrorWithArgs

Since 0.0.1. Stability: unstable.

Asserts the call reverts with the custom error `errorName` and these arguments (each a value or a predicate).

```ts
declare function revertWithCustomErrorWithArgs<const abi extends Abi, name extends ContractErrorName<abi>>(
  client: Client,
  call: CallLike,
  contract: { readonly abi: abi },
  errorName: name,
  args: ArgsTuple<ContractErrorArgs<abi, name>>
): Promise<void>
```

### userOpCompliant

Since 0.0.1. Stability: unstable.

Asserts the user operation keeps to ERC-7562's validation rules: the dev bundler's full validation finds no
violation (the EntryPoint refusing it rejects as the bundler does). Returns the report; the error lists every
violation with its rule.

```ts
declare function userOpCompliant(
  bundler: Validator,
  userOperation: UserOperation,
  options: { readonly entryPoint: Address }
): Promise<ValidationReport>
```

### userOpEmitted

Since 0.0.1. Stability: unstable.

Asserts the user operation's own execution emitted the event, with these arguments when given; events of other
operations in the same bundle never match.

```ts
declare function userOpEmitted<const abi extends Abi, name extends ContractEventName<abi>>(
  client: Client,
  op: UserOpLike,
  contract: { readonly abi: abi; readonly address?: Address | undefined },
  eventName: name,
  args?: Partial<{ readonly [K in keyof EventArgs<abi, name>]: Arg<EventArgs<abi, name>[K]> }> | undefined
): Promise<void>
```

### userOpReverted

Since 0.0.1. Stability: unstable.

Asserts the user operation was included and its call reverted; returns the revert, decoded.

```ts
declare function userOpReverted(client: Client, op: UserOpLike): Promise<DecodedRevert>
```

### userOpRevertedWith

Since 0.0.1. Stability: unstable.

Asserts the user operation's call reverted with `Error(string)` and exactly `reason`.

```ts
declare function userOpRevertedWith(client: Client, op: UserOpLike, reason: string): Promise<void>
```

### userOpRevertedWithCustomError

Since 0.0.1. Stability: unstable.

Asserts the user operation's call reverted with the contract's custom error `errorName`.

```ts
declare function userOpRevertedWithCustomError<const abi extends Abi, name extends ContractErrorName<abi>>(
  client: Client,
  op: UserOpLike,
  contract: { readonly abi: abi },
  errorName: name
): Promise<void>
```

### userOpSponsored

Since 0.0.1. Stability: unstable.

Asserts a paymaster paid for the user operation (`paymaster`, when given).

```ts
declare function userOpSponsored(client: Client, op: UserOpLike, paymaster?: Address): Promise<void>
```

### userOpSucceeded

Since 0.0.1. Stability: unstable.

Asserts the user operation was included and its call succeeded; returns its outcome.

```ts
declare function userOpSucceeded(
  client: Client,
  op: UserOpLike,
  options?: { readonly entryPoint?: Address | undefined }
): Promise<UserOpOutcome>
```

## Errors

### DevnetAssertionError

Since 0.0.1. Stability: unstable.

A failed assertion: what was asserted, the actual and expected values (test runners diff them), and the decoded
trace of the deepest failing call when one was available.

```ts
class DevnetAssertionError extends Error {
  override readonly name = "DevnetAssertionError"
  readonly assertion: string
  readonly actual: unknown
  readonly expected: unknown
  readonly operator: string
  readonly trace: string | undefined
  /** Asks test runners to show a diff of `expected` and `actual`. */
  readonly showDiff = true

  constructor(parameters: {
    readonly assertion: string
    readonly message: string
    readonly actual?: unknown
    readonly expected?: unknown
    readonly operator?: string | undefined
    readonly trace?: CallTrace | undefined
  })
}
```

## Models

### Arg

Since 0.0.1. Stability: unstable.

An expected value, or a predicate on the actual one.

```ts
type Arg<T> = T | ((value: T) => boolean)
```

### ArgsTuple

Since 0.0.1. Stability: unstable.

Arguments to match position by position, each a value or a predicate.

```ts
type ArgsTuple<T> = T extends ReadonlyArray<unknown> ? { readonly [I in keyof T]: Arg<T[I]> } : never
```

### CallLike

Since 0.0.1. Stability: unstable.

A call or transaction expected to revert: a promise, or a function returning one.

```ts
type CallLike = Promise<unknown> | (() => Promise<unknown>)
```

### EventArgs

Since 0.0.1. Stability: unstable.

An event's decoded arguments, by name.

```ts
type EventArgs<abi extends Abi, name extends ContractEventName<abi>> = ContractEventArgsFromTopics<abi, name>
```

### TxLike

Since 0.0.1. Stability: unstable.

A transaction: its hash, its receipt, what `send` returns, or a promise or function of one of those.

```ts
type TxLike =
  | Hash
  | TransactionReceipt
  | { readonly receipt: TransactionReceipt }
  | Promise<Hash | TransactionReceipt | { readonly receipt: TransactionReceipt }>
  | (() => Promise<Hash | TransactionReceipt | { readonly receipt: TransactionReceipt }>)
```

### UserOpLike

Since 0.0.1. Stability: unstable.

A user operation: its hash, a receipt, what `sendUserOperation` returns, or a promise or function of one.

```ts
type UserOpLike =
  | Hash
  | { readonly userOpHash: Hash }
  | { readonly hash: Hash; readonly receipt: unknown }
  | Promise<Hash | { readonly userOpHash: Hash } | { readonly hash: Hash; readonly receipt: unknown }>
  | (() => Promise<Hash | { readonly userOpHash: Hash } | { readonly hash: Hash; readonly receipt: unknown }>)
```

### UserOpOutcome

Since 0.0.1. Stability: unstable.

A user operation's outcome as its EntryPoint recorded it, with the logs of its own execution.

```ts
interface UserOpOutcome {
  readonly userOpHash: Hash
  readonly entryPoint: Address
  readonly sender: Address
  readonly paymaster: Address
  readonly nonce: bigint
  readonly success: boolean
  readonly actualGasCost: bigint
  readonly actualGasUsed: bigint
  readonly transactionHash: Hash
  /** The call's revert data, when it reverted. */
  readonly revertData: Hex | undefined
  /** The logs of this operation's execution only, not of other operations in its bundle. */
  readonly logs: ReadonlyArray<Log>
}
```

### Validator

Since 0.0.1. Stability: unstable.

What validates like the dev bundler: `createDevBundler`'s handle, or `devnet.<chain>.aa.bundler` of the dev
bundler.

```ts
interface Validator {
  readonly validate: (
    userOperation: UserOperation,
    options: { readonly entryPoint: Address }
  ) => Promise<ValidationReport>
}
```

## Utils

### anyValue

Since 0.0.1. Stability: unstable.

A predicate that accepts any value, for arguments an assertion does not care about.

```ts
declare function anyValue(_value: unknown): boolean
```
