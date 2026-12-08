/**
 * Assertions on ERC-4337 user operations, from the events their EntryPoint emitted.
 *
 * @since 0.0.1
 */
import {
  type Abi,
  type Address,
  type Client,
  type ContractErrorName,
  type ContractEventName,
  parseEventLogs
} from "viem"

import type { DecodedRevert } from "../../viem/decode.ts"
import { decodeWith, describe, DevnetAssertionError } from "./fail.ts"
import { type Arg, type EventArgs, matches, render } from "./match.ts"
import { outcomeOf, type UserOpLike, type UserOpOutcome } from "./userOp.ts"

type EventContract<abi extends Abi> = { readonly abi: abi; readonly address?: Address | undefined }

const zeroAddress: Address = "0x0000000000000000000000000000000000000000"

const userOperation = async (
  client: Client,
  op: UserOpLike,
  assertion: string,
  entryPoint?: Address | undefined
): Promise<UserOpOutcome> => {
  const outcome = await outcomeOf(client, op, entryPoint)
  if (outcome === undefined) {
    throw new DevnetAssertionError({
      assertion,
      message: "no EntryPoint recorded the user operation (not bundled yet?)"
    })
  }
  return outcome
}

const revertedOp = async (client: Client, op: UserOpLike, assertion: string) => {
  const outcome = await userOperation(client, op, assertion)
  if (outcome.success) {
    throw new DevnetAssertionError({ assertion, message: `expected user operation ${outcome.userOpHash} to revert` })
  }
  return outcome
}

/**
 * Asserts the user operation was included and its call succeeded; returns its outcome.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const userOpSucceeded = async (
  client: Client,
  op: UserOpLike,
  options?: { readonly entryPoint?: Address | undefined }
): Promise<UserOpOutcome> => {
  const outcome = await userOperation(client, op, "userOpSucceeded", options?.entryPoint)
  if (!outcome.success) {
    const decoded = decodeWith(client, outcome.revertData ?? "0x", undefined)
    throw new DevnetAssertionError({
      assertion: "userOpSucceeded",
      message: `user operation ${outcome.userOpHash} reverted with ${describe(decoded)}`,
      actual: false,
      expected: true
    })
  }
  return outcome
}

/**
 * Asserts the user operation was included and its call reverted; returns the revert, decoded.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const userOpReverted = async (client: Client, op: UserOpLike): Promise<DecodedRevert> => {
  const outcome = await revertedOp(client, op, "userOpReverted")
  return decodeWith(client, outcome.revertData ?? "0x", undefined)
}

/**
 * Asserts the user operation's call reverted with `Error(string)` and exactly `reason`.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const userOpRevertedWith = async (client: Client, op: UserOpLike, reason: string): Promise<void> => {
  const outcome = await revertedOp(client, op, "userOpRevertedWith")
  const decoded = decodeWith(client, outcome.revertData ?? "0x", undefined)
  if (decoded.kind !== "reason" || decoded.reason !== reason) {
    throw new DevnetAssertionError({
      assertion: "userOpRevertedWith",
      message: `expected reason ${JSON.stringify(reason)}, got ${describe(decoded)}`,
      actual: decoded.kind === "reason" ? decoded.reason : describe(decoded),
      expected: reason
    })
  }
}

/**
 * Asserts the user operation's call reverted with the contract's custom error `errorName`.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const userOpRevertedWithCustomError = async <const abi extends Abi, name extends ContractErrorName<abi>>(
  client: Client,
  op: UserOpLike,
  contract: { readonly abi: abi },
  errorName: name
): Promise<void> => {
  const outcome = await revertedOp(client, op, "userOpRevertedWithCustomError")
  const decoded = decodeWith(client, outcome.revertData ?? "0x", contract.abi)
  if (decoded.kind !== "custom" || decoded.errorName !== errorName) {
    throw new DevnetAssertionError({
      assertion: "userOpRevertedWithCustomError",
      message: `expected custom error ${errorName}, got ${describe(decoded)}`,
      actual: decoded.kind === "custom" ? decoded.errorName : describe(decoded),
      expected: errorName
    })
  }
}

/**
 * Asserts a paymaster paid for the user operation (`paymaster`, when given).
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const userOpSponsored = async (client: Client, op: UserOpLike, paymaster?: Address): Promise<void> => {
  const outcome = await userOperation(client, op, "userOpSponsored")
  const sponsored = outcome.paymaster.toLowerCase() !== zeroAddress &&
    (paymaster === undefined || outcome.paymaster.toLowerCase() === paymaster.toLowerCase())
  if (!sponsored) {
    throw new DevnetAssertionError({
      assertion: "userOpSponsored",
      message: outcome.paymaster === zeroAddress
        ? "the sender paid for the user operation itself"
        : `paid by ${outcome.paymaster}, expected ${paymaster}`,
      actual: outcome.paymaster,
      expected: paymaster ?? "a paymaster"
    })
  }
}

/**
 * Asserts the user operation's own execution emitted the event (from `contract.address`, when given), with these
 * arguments when given: events of other operations in the same bundle never match.
 *
 * @stability unstable
 * @category assertions
 * @since 0.0.1
 */
export const userOpEmitted = async <const abi extends Abi, name extends ContractEventName<abi>>(
  client: Client,
  op: UserOpLike,
  contract: EventContract<abi>,
  eventName: name,
  args?: Partial<{ readonly [K in keyof EventArgs<abi, name>]: Arg<EventArgs<abi, name>[K]> }> | undefined
): Promise<void> => {
  const outcome = await userOperation(client, op, "userOpEmitted")
  const logs = parseEventLogs({ abi: contract.abi, logs: [...outcome.logs], eventName })
    .filter((log) => contract.address === undefined || log.address.toLowerCase() === contract.address.toLowerCase())
  if (!logs.some((log) => args === undefined || matches(log.args, args))) {
    throw new DevnetAssertionError({
      assertion: "userOpEmitted",
      message: logs.length === 0
        ? `expected the user operation to emit ${eventName}`
        : `expected ${eventName} with ${render(args)}, got ${logs.map((log) => render(log.args)).join("; ")}`,
      actual: logs.map((log) => log.args),
      expected: args,
      operator: "deepStrictEqual"
    })
  }
}
