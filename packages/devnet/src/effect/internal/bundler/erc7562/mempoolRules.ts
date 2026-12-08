/**
 * ERC-7562's rules between operations, checked when full validation admits one: reputation (GREP-010/020,
 * UREP-020), entities that are another operation's sender (STO-040), associated storage in another operation's sender
 * (STO-041), one delegate per sender (AUTH-040), and the paymaster's deposit against everything it may pay (EREP-010).
 *
 * @since 0.0.1
 */
import type { Hex } from "viem"

import { factoryOf, type Operation, paymasterOf } from "../codec.ts"
import type { EntryPoint } from "../entryPoints.ts"
import { BundlerRpcError, codes } from "../errors.ts"
import type { Admitted, Entry } from "../mempool.ts"
import { countersOf, type Limits, type Reputation, statusOf } from "./reputation.ts"

type Role = "account" | "factory" | "paymaster"

/**
 * An operation's entities, lowercase: its sender, and its factory and paymaster when it has them.
 *
 * @internal
 */
export const entitiesOf = (op: Operation): ReadonlyArray<{ readonly role: Role; readonly address: Hex }> => {
  const factory = factoryOf(op)
  const paymaster = paymasterOf(op)
  return [
    { role: "account", address: op.sender.toLowerCase() as Hex },
    ...(factory === undefined ? [] : [{ role: "factory" as const, address: factory }]),
    ...(paymaster === undefined ? [] : [{ role: "paymaster" as const, address: paymaster }])
  ]
}

const reject = (code: number, message: string) => new BundlerRpcError({ code, message })

/**
 * The most an operation may cost: every gas limit at its `maxFeePerGas`.
 *
 * @internal
 */
export const maxCost = (op: Operation): bigint => {
  const limits = op as Operation & {
    readonly paymasterVerificationGasLimit?: bigint | undefined
    readonly paymasterPostOpGasLimit?: bigint | undefined
  }
  // v0.6 (the op with initCode) runs a paymaster's postOp under verificationGasLimit too: up to three times it.
  const verification = "initCode" in op && paymasterOf(op) !== undefined
    ? op.verificationGasLimit * BigInt(3)
    : op.verificationGasLimit
  const gas = op.preVerificationGas + verification + op.callGasLimit +
    (limits.paymasterVerificationGasLimit ?? BigInt(0)) + (limits.paymasterPostOpGasLimit ?? BigInt(0))
  return gas * op.maxFeePerGas
}

/**
 * Whether `candidate` may join the mempool beside `entries` (the op it replaces, if any, already left out).
 *
 * @internal
 */
export const admissionError = (input: {
  readonly entries: ReadonlyArray<Entry>
  readonly entryPoint: EntryPoint
  readonly op: Operation
  readonly admitted: Admitted
  readonly reputation: Reputation
  readonly limits: Limits
  readonly now: bigint
  /** The paymaster's EntryPoint deposit, when the op has one. */
  readonly deposit?: bigint | undefined
}): BundlerRpcError | undefined => {
  const { admitted, entryPoint, limits, op } = input
  const entries = input.entries.filter((entry) => entry.entryPoint.address === entryPoint.address)
  const sender = op.sender.toLowerCase() as Hex
  const referencing = (address: Hex) =>
    entries.filter((entry) => entitiesOf(entry.op).some((entity) => entity.address === address)).length

  for (const { address, role } of entitiesOf(op)) {
    // GREP: the sender's reputation counts only when it is staked; unstaked senders have UREP-010.
    if (role === "account" && !admitted.staked.account) continue
    const counters = countersOf(input.reputation, entryPoint.address, address, input.now)
    const status = statusOf(counters, limits)
    if (status === "banned") return reject(codes.reputation, `${role} ${address} is banned (GREP-010)`)
    if (status === "throttled" && referencing(address) >= limits.throttledEntityMempoolCount) {
      return reject(codes.reputation, `${role} ${address} is throttled (GREP-020)`)
    }
    if (role !== "account" && !admitted.staked[role]) {
      const rate = counters.opsSeen === 0 ? 0 : counters.opsIncluded / counters.opsSeen
      const allowed = limits.sameUnstakedEntityMempoolCount +
        Math.floor(rate * Math.min(counters.opsIncluded, limits.maxOpsAllowedUnstakedEntity))
      if (referencing(address) >= allowed) {
        return reject(
          codes.insufficientStake,
          `${role} ${address} must be staked to have more than ${allowed} user operations in the mempool (UREP-020)`
        )
      }
    }
  }

  // STO-040, both ways round.
  for (const { address, role } of entitiesOf(op)) {
    if (role === "account") continue
    if (entries.some((entry) => entry.op.sender.toLowerCase() === address)) {
      return reject(
        codes.opcodeValidation,
        `A ${role} at ${address} in this UserOperation is used as a sender entity in another UserOperation currently in mempool (STO-040)`
      )
    }
  }
  if (
    entries.some((entry) =>
      entitiesOf(entry.op).some((entity) => entity.role !== "account" && entity.address === sender)
    )
  ) {
    return reject(
      codes.opcodeValidation,
      `The sender address ${sender} is used as a different entity in another UserOperation currently in mempool (STO-040)`
    )
  }

  // STO-041: no op uses associated storage in a contract that is another op's sender.
  const otherSenders = new Set(
    entries.filter((entry) => entry.op.sender.toLowerCase() !== sender).map((entry) => entry.op.sender.toLowerCase())
  )
  const intoSender = admitted.associated.find((contract) => otherSenders.has(contract))
  if (intoSender !== undefined) {
    return reject(
      codes.opcodeValidation,
      `UserOperation uses associated storage in ${intoSender}, the sender of another UserOperation in the mempool (STO-041)`
    )
  }
  if (
    entries.some((entry) =>
      entry.op.sender.toLowerCase() !== sender && (entry.admitted?.associated ?? []).includes(sender)
    )
  ) {
    return reject(
      codes.opcodeValidation,
      `another UserOperation in the mempool uses associated storage in this UserOperation's sender ${sender} (STO-041)`
    )
  }

  // AUTH-040: one delegate per sender.
  const delegate = op.authorization?.address.toLowerCase()
  if (delegate !== undefined) {
    const other = entries.find((entry) =>
      entry.op.sender.toLowerCase() === sender && entry.op.authorization !== undefined &&
      entry.op.authorization.address.toLowerCase() !== delegate
    )
    if (other !== undefined) {
      return reject(
        codes.invalidParams,
        `sender ${sender} has a UserOperation in the mempool that delegates to ${
          other.op.authorization!.address
        } (AUTH-040)`
      )
    }
  }

  // EREP-010: the paymaster's deposit covers every op it may pay for.
  const paymaster = paymasterOf(op)
  if (paymaster !== undefined && input.deposit !== undefined) {
    const owed = entries
      .filter((entry) => paymasterOf(entry.op) === paymaster)
      .reduce((total, entry) => total + maxCost(entry.op), maxCost(op))
    if (owed > input.deposit) {
      return reject(
        codes.paymasterDeposit,
        `paymaster ${paymaster} deposit ${input.deposit} does not cover ${owed}, the most its user operations in the mempool may cost (EREP-010)`
      )
    }
  }
  return undefined
}
