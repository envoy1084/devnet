/**
 * The assertions of `devnet/assert` as effects on a chain: the same names and checks, with the chain instead of a
 * client. A failed assertion is a defect carrying `DevnetAssertionError` (a test that asserts wrongly is broken, not
 * recoverable); RPC failures stay typed `DevnetError`s. A call, transaction or operation may be an effect: it runs
 * first, and a failure other than a revert is passed on unchanged.
 *
 * **Example** (A custom error and an event)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Assert } from "devnet/effect"
 *
 * const test = Effect.gen(function*() {
 *   yield* Assert.revertWithCustomError(l1, vault.read.withdraw([100n]), vault, "Insufficient")
 *   yield* Assert.emit(l1, l1.send({ to: vault.address, data }), vault, "Deposited")
 * })
 * ```
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import type {
  Abi,
  Address,
  Client,
  ContractErrorArgs,
  ContractErrorName,
  ContractEventName,
  Hash,
  TransactionReceipt
} from "viem"

import * as Promises from "../assert.ts"
import type { DecodedRevert } from "../viem/decode.ts"
import type * as Chain from "./Chain.ts"
import type * as DevnetError from "./DevnetError.ts"

type Run<A> = A | Effect.Effect<Awaited<A>, DevnetError.DevnetError>

/** A call expected to revert: what `devnet/assert` takes, or an effect. */
type Call = Run<Promise<unknown>> | Promises.CallLike

/** A transaction: what `devnet/assert` takes, or an effect of a hash, a receipt or a `send` result. */
type Tx =
  | Promises.TxLike
  | Effect.Effect<Hash | TransactionReceipt | { readonly receipt: TransactionReceipt }, DevnetError.DevnetError>

/** A user operation: what `devnet/assert` takes, or an effect of one. */
type Op =
  | Promises.UserOpLike
  | Effect.Effect<Hash | { readonly hash: Hash; readonly receipt: unknown }, DevnetError.DevnetError>

const isRevert = (error: DevnetError.DevnetError) =>
  error.reason._tag === "ContractReverted" || error.reason._tag === "UserOperationReverted"

// An effect runs first: its value, or a revert to inspect; any other failure is passed on. The call reaches the
// assertion as a function, so no promise is held in between.
const withCall = <A>(
  call: Call,
  f: (call: Promises.CallLike) => Effect.Effect<A, DevnetError.DevnetError>
): Effect.Effect<A, DevnetError.DevnetError> => {
  if (!Effect.isEffect(call)) return f(call as Promises.CallLike)
  return Effect.flatMap(Effect.exit(call as Effect.Effect<unknown, DevnetError.DevnetError>), (exit) => {
    if (Exit.isSuccess(exit)) return f(() => Promise.resolve(exit.value))
    const failure = exit.cause.reasons.find((reason) => reason._tag === "Fail")
    const error = failure?._tag === "Fail" ? failure.error : undefined
    return error !== undefined && isRevert(error) ? f(() => Promise.reject(error)) : Effect.failCause(exit.cause)
  })
}

// An effect runs first and its value is asserted on; anything else is asserted on as it is.
const withValue = <I, A>(
  input: unknown,
  f: (value: I) => Effect.Effect<A, DevnetError.DevnetError>
): Effect.Effect<A, DevnetError.DevnetError> =>
  Effect.isEffect(input)
    ? Effect.flatMap(input as Effect.Effect<unknown, DevnetError.DevnetError>, (value) => f(value as I))
    : f(input as I)

// Runs a `devnet/assert` assertion with the chain's client: viem failures become DevnetErrors, a failed assertion a
// defect.
const assertOn = <A>(chain: Chain.Handle<string, any>, f: (client: Client) => Promise<A>) =>
  chain.use((client) => f(client))

/**
 * Asserts the call reverts, and returns its decoded revert.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const revert = (
  chain: Chain.Handle<string, any>,
  call: Call
): Effect.Effect<DecodedRevert, DevnetError.DevnetError> =>
  withCall(call, (resolved) => assertOn(chain, (client) => Promises.revert(client, resolved)))

/**
 * Asserts the call reverts with `Error(string)` and exactly `reason`.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const revertWith = (
  chain: Chain.Handle<string, any>,
  call: Call,
  reason: string
): Effect.Effect<void, DevnetError.DevnetError> =>
  withCall(call, (resolved) => assertOn(chain, (client) => Promises.revertWith(client, resolved, reason)))

/**
 * Asserts the call reverts with the contract's custom error `errorName`.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const revertWithCustomError = <const abi extends Abi, name extends ContractErrorName<abi>>(
  chain: Chain.Handle<string, any>,
  call: Call,
  contract: { readonly abi: abi },
  errorName: name
): Effect.Effect<void, DevnetError.DevnetError> =>
  withCall(
    call,
    (resolved) => assertOn(chain, (client) => Promises.revertWithCustomError(client, resolved, contract, errorName))
  )

/**
 * Asserts the call reverts with the custom error `errorName` and these arguments (each a value or a predicate).
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const revertWithCustomErrorWithArgs = <const abi extends Abi, name extends ContractErrorName<abi>>(
  chain: Chain.Handle<string, any>,
  call: Call,
  contract: { readonly abi: abi },
  errorName: name,
  args: Promises.ArgsTuple<ContractErrorArgs<abi, name>>
): Effect.Effect<void, DevnetError.DevnetError> =>
  withCall(
    call,
    (resolved) =>
      assertOn(chain, (client) => Promises.revertWithCustomErrorWithArgs(client, resolved, contract, errorName, args))
  )

/**
 * Asserts the transaction emitted the event (from `contract.address`, when given).
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const emit = <const abi extends Abi, name extends ContractEventName<abi>>(
  chain: Chain.Handle<string, any>,
  tx: Tx,
  contract: { readonly abi: abi; readonly address?: Address | undefined },
  eventName: name
): Effect.Effect<void, DevnetError.DevnetError> =>
  withValue(
    tx,
    (resolved: Promises.TxLike) => assertOn(chain, (client) => Promises.emit(client, resolved, contract, eventName))
  )

/**
 * Asserts the transaction emitted the event with these arguments, by name or by position.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const emitWithArgs = <const abi extends Abi, name extends ContractEventName<abi>>(
  chain: Chain.Handle<string, any>,
  tx: Tx,
  contract: { readonly abi: abi; readonly address?: Address | undefined },
  eventName: name,
  args:
    | Partial<{ readonly [K in keyof Promises.EventArgs<abi, name>]: Promises.Arg<Promises.EventArgs<abi, name>[K]> }>
    | ReadonlyArray<unknown>
): Effect.Effect<void, DevnetError.DevnetError> =>
  withValue(
    tx,
    (resolved: Promises.TxLike) =>
      assertOn(chain, (client) => Promises.emitWithArgs(client, resolved, contract, eventName, args))
  )

/**
 * Asserts each address's ether balance changed by exactly `amount` in the transaction.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const balancesHaveChanged = (
  chain: Chain.Handle<string, any>,
  tx: Tx,
  changes: ReadonlyArray<{ readonly address: Address; readonly amount: bigint }>,
  options?: { readonly includeFee?: boolean | undefined }
): Effect.Effect<void, DevnetError.DevnetError> =>
  withValue(
    tx,
    (resolved: Promises.TxLike) =>
      assertOn(chain, (client) => Promises.balancesHaveChanged(client, resolved, changes, options))
  )

/**
 * Asserts each address's ERC-20 balance changed by exactly `amount` in the transaction.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const erc20BalancesHaveChanged = (
  chain: Chain.Handle<string, any>,
  tx: Tx,
  token: Address | { readonly address: Address },
  changes: ReadonlyArray<{ readonly address: Address; readonly amount: bigint }>
): Effect.Effect<void, DevnetError.DevnetError> =>
  withValue(
    tx,
    (resolved: Promises.TxLike) =>
      assertOn(chain, (client) => Promises.erc20BalancesHaveChanged(client, resolved, token, changes))
  )

/**
 * Asserts `owner`'s ERC-20 allowance for `spender` is exactly `amount`.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const erc20AllowanceIs = (
  chain: Chain.Handle<string, any>,
  token: Address | { readonly address: Address },
  owner: Address,
  spender: Address,
  amount: bigint
): Effect.Effect<void, DevnetError.DevnetError> =>
  assertOn(chain, (client) => Promises.erc20AllowanceIs(client, token, owner, spender, amount))

/**
 * Asserts the user operation was included and its call succeeded; returns its outcome.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const userOpSucceeded = (
  chain: Chain.Handle<string, any>,
  op: Op,
  options?: { readonly entryPoint?: Address | undefined }
): Effect.Effect<Promises.UserOpOutcome, DevnetError.DevnetError> =>
  withValue(
    op,
    (resolved: Promises.UserOpLike) => assertOn(chain, (client) => Promises.userOpSucceeded(client, resolved, options))
  )

/**
 * Asserts the user operation was included and its call reverted; returns the revert, decoded.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const userOpReverted = (
  chain: Chain.Handle<string, any>,
  op: Op
): Effect.Effect<DecodedRevert, DevnetError.DevnetError> =>
  withValue(
    op,
    (resolved: Promises.UserOpLike) => assertOn(chain, (client) => Promises.userOpReverted(client, resolved))
  )

/**
 * Asserts the user operation's call reverted with `Error(string)` and exactly `reason`.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const userOpRevertedWith = (
  chain: Chain.Handle<string, any>,
  op: Op,
  reason: string
): Effect.Effect<void, DevnetError.DevnetError> =>
  withValue(
    op,
    (resolved: Promises.UserOpLike) =>
      assertOn(chain, (client) => Promises.userOpRevertedWith(client, resolved, reason))
  )

/**
 * Asserts the user operation's call reverted with the contract's custom error `errorName`.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const userOpRevertedWithCustomError = <const abi extends Abi, name extends ContractErrorName<abi>>(
  chain: Chain.Handle<string, any>,
  op: Op,
  contract: { readonly abi: abi },
  errorName: name
): Effect.Effect<void, DevnetError.DevnetError> =>
  withValue(
    op,
    (resolved: Promises.UserOpLike) =>
      assertOn(chain, (client) => Promises.userOpRevertedWithCustomError(client, resolved, contract, errorName))
  )

/**
 * Asserts a paymaster paid for the user operation (`paymaster`, when given).
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const userOpSponsored = (
  chain: Chain.Handle<string, any>,
  op: Op,
  paymaster?: Address
): Effect.Effect<void, DevnetError.DevnetError> =>
  withValue(
    op,
    (resolved: Promises.UserOpLike) =>
      assertOn(chain, (client) => Promises.userOpSponsored(client, resolved, paymaster))
  )

/**
 * Asserts the user operation's own execution emitted the event, with these arguments when given.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const userOpEmitted = <const abi extends Abi, name extends ContractEventName<abi>>(
  chain: Chain.Handle<string, any>,
  op: Op,
  contract: { readonly abi: abi; readonly address?: Address | undefined },
  eventName: name,
  args?:
    | Partial<{ readonly [K in keyof Promises.EventArgs<abi, name>]: Promises.Arg<Promises.EventArgs<abi, name>[K]> }>
    | undefined
): Effect.Effect<void, DevnetError.DevnetError> =>
  withValue(
    op,
    (resolved: Promises.UserOpLike) =>
      assertOn(chain, (client) => Promises.userOpEmitted(client, resolved, contract, eventName, args))
  )
