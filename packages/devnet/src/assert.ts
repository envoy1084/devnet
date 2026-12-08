/**
 * Assertions for contract tests, without Effect and without a test framework: Hardhat's names
 * (`revertWithCustomError`, `emitWithArgs`, `balancesHaveChanged`, …) with the client first, plus ERC-20 and ERC-4337
 * user-operation assertions. A failed assertion throws `DevnetAssertionError`, with the decoded trace when one was
 * available; RPC failures throw as they are.
 *
 * **Example** (A custom error and an event)
 *
 * ```ts
 * import { emitWithArgs, revertWithCustomErrorWithArgs } from "devnet/assert"
 *
 * await revertWithCustomErrorWithArgs(client, vault.write.withdraw([100n]), vault, "Insufficient", [0n, 100n])
 * await emitWithArgs(client, vault.write.deposit([100n]), vault, "Deposited", { amount: 100n })
 * ```
 *
 * @stability unstable
 * @since 0.0.1
 */
import {
  type Abi,
  type Address,
  type Client,
  type ContractErrorArgs,
  type ContractErrorName,
  type ContractEventName,
  erc20Abi,
  type Hex,
  parseEventLogs,
  type PublicClient
} from "viem"

import { aloneInBlock, etherChanges, feeOf } from "./internal/assert/balances.ts"
import { decodeWith, describe, DevnetAssertionError } from "./internal/assert/fail.ts"
import { type Arg, type ArgsTuple, type EventArgs, matches, render } from "./internal/assert/match.ts"
import { type CallLike, receiptOf, resolveTx, settle, type TxLike } from "./internal/assert/resolve.ts"
import { getTrace, traceTransaction } from "./viem/actions/tracing.ts"
import { type DecodedRevert, getRevertData } from "./viem/decode.ts"

export {
  /**
   * A call or transaction expected to revert: a promise, or a function returning one.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type CallLike,
  /**
   * A transaction: its hash, its receipt, what `send` returns, or a promise or function of one of those.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type TxLike
} from "./internal/assert/resolve.ts"

export {
  /**
   * A failed assertion: what was asserted, the actual and expected values (test runners diff them), and the decoded
   * trace of the deepest failing call when one was available.
   *
   * @stability unstable
   * @category errors
   * @since 0.0.1
   */
  DevnetAssertionError
} from "./internal/assert/fail.ts"
export {
  /**
   * A user operation: its hash, a receipt, what `sendUserOperation` returns, or a promise or function of one.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type UserOpLike,
  /**
   * A user operation's outcome as its EntryPoint recorded it, with the logs of its own execution.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type UserOpOutcome
} from "./internal/assert/userOp.ts"

export {
  /**
   * An expected value, or a predicate on the actual one.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type Arg,
  /**
   * Arguments to match position by position, each a value or a predicate.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type ArgsTuple,
  /**
   * An event's decoded arguments, by name.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type EventArgs
} from "./internal/assert/match.ts"

export {
  /**
   * Asserts the user operation's own execution emitted the event, with these arguments when given; events of other
   * operations in the same bundle never match.
   *
   * @stability unstable
   * @category assertions
   * @since 0.0.1
   */
  userOpEmitted,
  /**
   * Asserts the user operation was included and its call reverted; returns the revert, decoded.
   *
   * @stability unstable
   * @category assertions
   * @since 0.0.1
   */
  userOpReverted,
  /**
   * Asserts the user operation's call reverted with `Error(string)` and exactly `reason`.
   *
   * @stability unstable
   * @category assertions
   * @since 0.0.1
   */
  userOpRevertedWith,
  /**
   * Asserts the user operation's call reverted with the contract's custom error `errorName`.
   *
   * @stability unstable
   * @category assertions
   * @since 0.0.1
   */
  userOpRevertedWithCustomError,
  /**
   * Asserts a paymaster paid for the user operation (`paymaster`, when given).
   *
   * @stability unstable
   * @category assertions
   * @since 0.0.1
   */
  userOpSponsored,
  /**
   * Asserts the user operation was included and its call succeeded; returns its outcome.
   *
   * @stability unstable
   * @category assertions
   * @since 0.0.1
   */
  userOpSucceeded
} from "./internal/assert/userOpAssertions.ts"

export {
  /**
   * Asserts the user operation keeps to ERC-7562's validation rules: the dev bundler's full validation finds no
   * violation (the EntryPoint refusing it rejects as the bundler does). Returns the report; the error lists every
   * violation with its rule.
   *
   * @stability unstable
   * @category assertions
   * @since 0.0.1
   */
  userOpCompliant,
  /**
   * What validates like the dev bundler: `createDevBundler`'s handle, or `devnet.<chain>.aa.bundler` of the dev
   * bundler.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type Validator
} from "./internal/assert/compliance.ts"

/**
 * A predicate that accepts any value, for arguments an assertion does not care about.
 *
 * @stability unstable
 * @category utils
 * @since 0.0.1
 */
export const anyValue = (_value: unknown): boolean => true

const isRevert = (error: unknown): boolean => {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if (cause.name === "TransactionRevertedError" || (cause as { readonly code?: unknown }).code === 3) return true
    if (/revert/i.test(cause.message)) return true
  }
  return false
}

// The revert data and trace of a call expected to revert; a success fails the assertion.
const reverted = async (client: Client, call: CallLike, assertion: string) => {
  const outcome = await settle(call)
  if (outcome.ok) {
    const receipt = await receiptOf(client, outcome.value).catch(() => undefined)
    if (receipt?.status !== "reverted") {
      throw new DevnetAssertionError({ assertion, message: "expected a revert, but the call succeeded" })
    }
    const trace = await traceTransaction(client, { hash: receipt.transactionHash }).catch(() => undefined)
    return { data: (trace?.output ?? "0x") as Hex, trace }
  }
  const data = getRevertData(outcome.error)
  if (data === undefined && !isRevert(outcome.error)) throw outcome.error
  return { data: data ?? "0x", trace: getTrace(outcome.error) }
}

/**
 * Asserts the call reverts, and returns its decoded revert.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const revert = async (client: Client, call: CallLike): Promise<DecodedRevert> => {
  const { data } = await reverted(client, call, "revert")
  return decodeWith(client, data, undefined)
}

/**
 * Asserts the call reverts with `Error(string)` and exactly `reason`.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const revertWith = async (client: Client, call: CallLike, reason: string): Promise<void> => {
  const { data, trace } = await reverted(client, call, "revertWith")
  const decoded = decodeWith(client, data, undefined)
  if (decoded.kind !== "reason" || decoded.reason !== reason) {
    throw new DevnetAssertionError({
      assertion: "revertWith",
      message: `expected reason ${JSON.stringify(reason)}, got ${describe(decoded)}`,
      actual: decoded.kind === "reason" ? decoded.reason : describe(decoded),
      expected: reason,
      trace
    })
  }
}

const customError = async (
  client: Client,
  call: CallLike,
  abi: Abi,
  errorName: string,
  assertion: string
) => {
  const { data, trace } = await reverted(client, call, assertion)
  const decoded = decodeWith(client, data, abi)
  if (decoded.kind !== "custom" || decoded.errorName !== errorName) {
    throw new DevnetAssertionError({
      assertion,
      message: `expected custom error ${errorName}, got ${describe(decoded)}`,
      actual: decoded.kind === "custom" ? decoded.errorName : describe(decoded),
      expected: errorName,
      trace
    })
  }
  return { decoded, trace }
}

/**
 * Asserts the call reverts with the contract's custom error `errorName`, from the contract or any call it made.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const revertWithCustomError = async <const abi extends Abi, name extends ContractErrorName<abi>>(
  client: Client,
  call: CallLike,
  contract: { readonly abi: abi },
  errorName: name
): Promise<void> => {
  await customError(client, call, contract.abi, errorName, "revertWithCustomError")
}

/**
 * Asserts the call reverts with the custom error `errorName` and these arguments (each a value or a predicate).
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const revertWithCustomErrorWithArgs = async <const abi extends Abi, name extends ContractErrorName<abi>>(
  client: Client,
  call: CallLike,
  contract: { readonly abi: abi },
  errorName: name,
  args: ArgsTuple<ContractErrorArgs<abi, name>>
): Promise<void> => {
  const { decoded, trace } = await customError(client, call, contract.abi, errorName, "revertWithCustomErrorWithArgs")
  const actual = (decoded as Extract<DecodedRevert, { kind: "custom" }>).args
  if (!matches(actual, args)) {
    throw new DevnetAssertionError({
      assertion: "revertWithCustomErrorWithArgs",
      message: `expected ${errorName}(${render(args).slice(1, -1)}), got ${errorName}(${render(actual).slice(1, -1)})`,
      actual,
      expected: args,
      operator: "deepStrictEqual",
      trace
    })
  }
}

type EventContract<abi extends Abi> = { readonly abi: abi; readonly address?: Address | undefined }

const eventsOf = async (client: Client, tx: TxLike, contract: EventContract<Abi>, eventName: string) => {
  const receipt = await resolveTx(client, tx)
  return parseEventLogs({ abi: contract.abi, logs: receipt.logs, eventName })
    .filter((log) => contract.address === undefined || log.address.toLowerCase() === contract.address.toLowerCase())
}

/**
 * Asserts the transaction emitted the event (from `contract.address`, when given).
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const emit = async <const abi extends Abi, name extends ContractEventName<abi>>(
  client: Client,
  tx: TxLike,
  contract: EventContract<abi>,
  eventName: name
): Promise<void> => {
  if ((await eventsOf(client, tx, contract, eventName)).length === 0) {
    throw new DevnetAssertionError({ assertion: "emit", message: `expected the transaction to emit ${eventName}` })
  }
}

/**
 * Asserts the transaction emitted the event with these arguments: by name (any subset) or by position, each a value
 * or a predicate. Any one matching log passes.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const emitWithArgs = async <const abi extends Abi, name extends ContractEventName<abi>>(
  client: Client,
  tx: TxLike,
  contract: EventContract<abi>,
  eventName: name,
  args:
    | Partial<{ readonly [K in keyof EventArgs<abi, name>]: Arg<EventArgs<abi, name>[K]> }>
    | ReadonlyArray<unknown>
): Promise<void> => {
  const logs = await eventsOf(client, tx, contract, eventName)
  const event = contract.abi.find((item) => item.type === "event" && item.name === eventName) as
    | { readonly inputs: ReadonlyArray<{ readonly name?: string }> }
    | undefined
  const positional = (logArgs: unknown) =>
    Array.isArray(logArgs)
      ? logArgs
      : (event?.inputs ?? []).map((input, index) => (logArgs as Record<string, unknown>)[input.name ?? String(index)])
  const found = logs.some((log) =>
    Array.isArray(args)
      ? matches(positional(log.args), args)
      : matches(log.args, args)
  )
  if (!found) {
    throw new DevnetAssertionError({
      assertion: "emitWithArgs",
      message: logs.length === 0
        ? `expected the transaction to emit ${eventName}`
        : `expected ${eventName} with ${render(args)}, got ${logs.map((log) => render(log.args)).join("; ")}`,
      actual: logs.map((log) => log.args),
      expected: args,
      operator: "deepStrictEqual"
    })
  }
}

/**
 * Asserts each address's ether balance changed by exactly `amount` in the transaction. Exact even when other
 * transactions share its block (from the `prestateTracer` diff); the sender's fee (gas, and the L1 fee on OP Stack
 * chains) is added back unless `includeFee`.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const balancesHaveChanged = async (
  client: Client,
  tx: TxLike,
  changes: ReadonlyArray<{ readonly address: Address; readonly amount: bigint }>,
  options?: { readonly includeFee?: boolean | undefined }
): Promise<void> => {
  const receipt = await resolveTx(client, tx)
  const measured = await etherChanges(client, receipt, changes.map((change) => change.address))
  const actual = changes.map(({ address }) => {
    const raw = measured.get(address.toLowerCase()) ?? BigInt(0)
    const sender = address.toLowerCase() === receipt.from.toLowerCase()
    return { address, amount: sender && options?.includeFee !== true ? raw + feeOf(receipt) : raw }
  })
  if (!actual.every((change, index) => change.amount === changes[index]!.amount)) {
    throw new DevnetAssertionError({
      assertion: "balancesHaveChanged",
      message: actual.filter((change, index) => change.amount !== changes[index]!.amount)
        .map((change) =>
          `${change.address} changed by ${change.amount}, expected ${
            changes.find((expected) => expected.address === change.address)!.amount
          }`
        ).join("; "),
      actual,
      expected: changes,
      operator: "deepStrictEqual"
    })
  }
}

const tokenAddress = (
  token: Address | { readonly address: Address }
) => (typeof token === "string" ? token : token.address)

/**
 * Asserts each address's ERC-20 balance changed by exactly `amount` in the transaction, read from the block before
 * and the transaction's block: the transaction must be alone in its block (`MultipleTransactionsInBlockError`
 * otherwise).
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const erc20BalancesHaveChanged = async (
  client: Client,
  tx: TxLike,
  token: Address | { readonly address: Address },
  changes: ReadonlyArray<{ readonly address: Address; readonly amount: bigint }>
): Promise<void> => {
  const receipt = await resolveTx(client, tx)
  await aloneInBlock(client, receipt)
  const balanceAt = (address: Address, blockNumber: bigint) =>
    (client as PublicClient).readContract({
      address: tokenAddress(token),
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [address],
      blockNumber
    })
  const actual = await Promise.all(changes.map(async ({ address }) => ({
    address,
    amount: (await balanceAt(address, receipt.blockNumber)) -
      (await balanceAt(address, receipt.blockNumber - BigInt(1)))
  })))
  if (!actual.every((change, index) => change.amount === changes[index]!.amount)) {
    throw new DevnetAssertionError({
      assertion: "erc20BalancesHaveChanged",
      message: `expected ${render(changes)}, got ${render(actual)}`,
      actual,
      expected: changes,
      operator: "deepStrictEqual"
    })
  }
}

/**
 * Asserts `owner`'s ERC-20 allowance for `spender` is exactly `amount`.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const erc20AllowanceIs = async (
  client: Client,
  token: Address | { readonly address: Address },
  owner: Address,
  spender: Address,
  amount: bigint
): Promise<void> => {
  const actual = await (client as PublicClient).readContract({
    address: tokenAddress(token),
    abi: erc20Abi,
    functionName: "allowance",
    args: [owner, spender]
  })
  if (actual !== amount) {
    throw new DevnetAssertionError({
      assertion: "erc20AllowanceIs",
      message: `allowance of ${spender} from ${owner} is ${actual}, expected ${amount}`,
      actual,
      expected: amount
    })
  }
}
