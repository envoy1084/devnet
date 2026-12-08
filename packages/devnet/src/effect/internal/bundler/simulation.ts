/**
 * Simulating user operations against the real EntryPoint's storage. v0.7+ run `EntryPointSimulations` in place of
 * the EntryPoint's code (a state override built once per chain and version); v0.6 simulates on itself, and its
 * simulation functions always revert with the result.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import {
  type Address,
  type Client,
  decodeErrorResult,
  decodeFunctionResult,
  encodeFunctionData,
  getContractAddress,
  type Hex,
  keccak256,
  numberToHex,
  toHex
} from "viem"

import { type Operation, structOf } from "./codec.ts"
import type { EntryPoint } from "./entryPoints.ts"
import { type BundlerRpcError, failedOp, internal } from "./errors.ts"
import { attempt, request } from "./node.ts"

/**
 * Code to put at addresses for one call.
 *
 * @internal
 */
export type StateOverride = Readonly<
  Record<
    string,
    {
      readonly code?: Hex | undefined
      readonly balance?: Hex | undefined
      readonly stateDiff?: Readonly<Record<Hex, Hex>> | undefined
    }
  >
>

const simulator: Address = "0x000000000000000000000000000000000000c0de"
const simulationGas = numberToHex(30_000_000)

const overrides = new WeakMap<object, Map<string, StateOverride>>()

/**
 * Where the v0.8+ simulation contract's code is put for a call: the real EntryPoint delegate-calls into it
 * (`delegateAndRevert`), so it runs on the EntryPoint's storage and resolves the real SenderCreator.
 *
 * @internal
 */
export const simulationAddress = (entryPoint: EntryPoint): Address =>
  getContractAddress({
    opcode: "CREATE2",
    from: simulator,
    salt: keccak256(toHex(`devnet/bundler/simulations/${entryPoint.version}`)),
    bytecode: "0x00"
  })

/**
 * The state override a simulation runs with, built once per chain client and version from the simulation contract's
 * runtime (its creation code run in an `eth_call`):
 *
 * - v0.7: the EntryPoint's own address runs the simulation code, and the SenderCreator its constructor created (an
 *   immutable, at an address of that `eth_call`) gets the real SenderCreator's code;
 * - v0.8+: the code sits at `simulationAddress`, for `delegateAndRevert`.
 *
 * @internal
 */
export const simulationOverride = (
  client: Client,
  entryPoint: EntryPoint
): Effect.Effect<StateOverride, BundlerRpcError> =>
  Effect.gen(function*() {
    if (entryPoint.simulations === undefined) return {}
    let byVersion = overrides.get(client)
    if (byVersion === undefined) {
      byVersion = new Map()
      overrides.set(client, byVersion)
    }
    const cached = byVersion.get(entryPoint.version)
    if (cached !== undefined) return cached
    const runtime = yield* request<Hex>(client, "eth_call", [
      { from: simulator, data: entryPoint.simulations.bytecode, gas: simulationGas },
      "latest"
    ])
    const senderCreatorCode = yield* request<Hex>(client, "eth_getCode", [entryPoint.senderCreator, "latest"])
    if (senderCreatorCode === "0x") {
      return yield* internal(
        `EntryPoint ${entryPoint.version} is not deployed (no SenderCreator at ${entryPoint.senderCreator})`
      )
    }
    const ephemeral = getContractAddress({
      from: getContractAddress({ from: simulator, nonce: BigInt(0) }),
      nonce: BigInt(1)
    })
    const override: StateOverride = entryPoint.version === "0.7"
      ? { [entryPoint.address]: { code: runtime }, [ephemeral]: { code: senderCreatorCode } }
      : { [simulationAddress(entryPoint)]: { code: runtime } }
    byVersion.set(entryPoint.version, override)
    return override
  })

/**
 * The transaction that runs a simulation function: on the EntryPoint itself (v0.6's own functions, v0.7 under the
 * override), or through its `delegateAndRevert` (v0.8+).
 *
 * @internal
 */
export const simulationCall = (entryPoint: EntryPoint, functionName: string, args: ReadonlyArray<unknown>) => {
  const abi = entryPoint.simulations?.abi ?? entryPoint.abi
  const data = encodeFunctionData({ abi, functionName, args } as never)
  if (entryPoint.version === "0.6" || entryPoint.version === "0.7") {
    return { from: simulator, to: entryPoint.address, data, gas: simulationGas }
  }
  return {
    from: simulator,
    to: entryPoint.address,
    data: encodeFunctionData({
      abi: entryPoint.abi,
      functionName: "delegateAndRevert",
      args: [simulationAddress(entryPoint), data]
    } as never),
    gas: simulationGas
  }
}

/**
 * A simulation's outcome from what the call returned or reverted with: through `delegateAndRevert`, always a revert
 * `DelegateAndRevert(success, data)`, unwrapped here.
 *
 * @internal
 */
export const unwrapSimulation = (
  entryPoint: EntryPoint,
  outcome: { readonly status: "success" | "reverted"; readonly data: Hex }
): { readonly status: "success" | "reverted"; readonly data: Hex } => {
  if (entryPoint.version === "0.6" || entryPoint.version === "0.7") return outcome
  try {
    const decoded = decodeErrorResult({ abi: entryPoint.abi, data: outcome.data })
    if (decoded.errorName === "DelegateAndRevert") {
      const [success, data] = decoded.args as unknown as readonly [boolean, Hex]
      return { status: success ? "success" : "reverted", data }
    }
  } catch {
    return outcome
  }
  return outcome
}

/**
 * A FailedOp (or FailedOpWithRevert) in revert data, as the error the bundler answers with; `undefined` for any
 * other revert.
 *
 * @internal
 */
export const decodeFailedOp = (entryPoint: EntryPoint, data: Hex): BundlerRpcError | undefined => {
  const abi = entryPoint.simulations?.abi ?? entryPoint.abi
  try {
    const decoded = decodeErrorResult({ abi, data })
    if (decoded.errorName === "FailedOp") return failedOp(String(decoded.args?.[1]))
    if (decoded.errorName === "FailedOpWithRevert") {
      return failedOp(String(decoded.args?.[1]), decoded.args?.[2] as Hex)
    }
    // A plain require in the EntryPoint (v0.8+'s "sender has no code" for an undelegated 7702 sender).
    if (decoded.errorName === "Error") return failedOp(String(decoded.args?.[0]))
  } catch {
    return undefined
  }
  return undefined
}

/**
 * An entity's stake in the EntryPoint, as validation reports it.
 *
 * @internal
 */
export interface StakeInfo {
  readonly stake: bigint
  readonly unstakeDelaySec: bigint
}

/**
 * What validation found: whether the account's or paymaster's signature failed, the aggregator, the time range both
 * allow (`validUntil` 0 means no end), the entities' stakes and the paymaster's context.
 *
 * @internal
 */
export interface ValidationResult {
  readonly preOpGas: bigint
  readonly accountSigFailed: boolean
  readonly paymasterSigFailed: boolean
  readonly aggregator: Address | undefined
  readonly validAfter: bigint
  readonly validUntil: bigint
  readonly senderInfo: StakeInfo
  readonly factoryInfo: StakeInfo
  readonly paymasterInfo: StakeInfo
  /** The aggregator's stake; zero without one. */
  readonly aggregatorInfo: StakeInfo
  readonly paymasterContext: Hex
}

const mask160 = (BigInt(1) << BigInt(160)) - BigInt(1)
const mask48 = (BigInt(1) << BigInt(48)) - BigInt(1)

/**
 * ERC-4337's packed validation data: aggregator (or 1 for a failed signature), validUntil, validAfter.
 *
 * @internal
 */
export const unpackValidationData = (data: bigint) => {
  const aggregator = data & mask160
  return {
    sigFailed: aggregator === BigInt(1),
    aggregator: aggregator > BigInt(1) ? (`0x${aggregator.toString(16).padStart(40, "0")}` as Address) : undefined,
    validUntil: (data >> BigInt(160)) & mask48,
    validAfter: (data >> BigInt(208)) & mask48
  }
}

/**
 * The time range two validation data both allow.
 *
 * @internal
 */
export const intersect = (
  a: { validAfter: bigint; validUntil: bigint },
  b: { validAfter: bigint; validUntil: bigint }
) => {
  const until = (x: bigint) => (x === BigInt(0) ? mask48 : x)
  const validUntil = until(a.validUntil) < until(b.validUntil) ? a.validUntil : b.validUntil
  return { validAfter: a.validAfter > b.validAfter ? a.validAfter : b.validAfter, validUntil }
}

const tryDecodeError = (abi: EntryPoint["abi"], data: Hex) => {
  try {
    return decodeErrorResult({ abi, data })
  } catch {
    return undefined
  }
}

const noStake: StakeInfo = { stake: BigInt(0), unstakeDelaySec: BigInt(0) }

const stakeOf = (info: { readonly stake: bigint; readonly unstakeDelaySec: bigint | number }): StakeInfo => ({
  stake: info.stake,
  unstakeDelaySec: BigInt(info.unstakeDelaySec)
})

/**
 * The arguments of `simulateValidation` for `op`, after `queued` ops of its sender (v0.7+).
 *
 * @internal
 */
export const validationArgs = (
  entryPoint: EntryPoint,
  op: Operation,
  queued: ReadonlyArray<Operation> = []
): ReadonlyArray<unknown> => {
  const struct = structOf(op, entryPoint.version)
  return entryPoint.simulations === undefined
    ? [struct]
    : [queued.map((before) => structOf(before, entryPoint.version)), struct]
}

/**
 * The result of `simulateValidation` from what the call returned or reverted with (before `unwrapSimulation`). A
 * FailedOp is the bundler error it names.
 *
 * @internal
 */
export const decodeValidation = (
  entryPoint: EntryPoint,
  args: ReadonlyArray<unknown>,
  raw: { readonly status: "success" | "reverted"; readonly data: Hex }
): Effect.Effect<ValidationResult, BundlerRpcError> =>
  Effect.gen(function*() {
    const outcome = unwrapSimulation(entryPoint, raw)
    const failed = decodeFailedOp(entryPoint, outcome.data)
    if (failed !== undefined) return yield* failed

    if (entryPoint.simulations === undefined) {
      // v0.6 always reverts, with the result as an error.
      const decoded = tryDecodeError(entryPoint.abi, outcome.data)
      if (decoded === undefined || !decoded.errorName.startsWith("ValidationResult")) {
        return yield* internal("simulateValidation gave no result", outcome.data)
      }
      const [returnInfo, senderInfo, factoryInfo, paymasterInfo] = decoded.args as unknown as readonly [
        {
          readonly preOpGas: bigint
          readonly sigFailed: boolean
          readonly validAfter: number
          readonly validUntil: number
          readonly paymasterContext: Hex
        },
        StakeInfo,
        StakeInfo,
        StakeInfo
      ]
      const aggregation = decoded.errorName === "ValidationResultWithAggregation"
        ? decoded.args![4] as { readonly aggregator: Address; readonly stakeInfo: StakeInfo }
        : undefined
      return {
        preOpGas: returnInfo.preOpGas,
        accountSigFailed: returnInfo.sigFailed,
        paymasterSigFailed: false,
        aggregator: aggregation?.aggregator,
        aggregatorInfo: stakeOf(aggregation?.stakeInfo ?? noStake),
        validAfter: BigInt(returnInfo.validAfter),
        validUntil: BigInt(returnInfo.validUntil),
        senderInfo: stakeOf(senderInfo),
        factoryInfo: stakeOf(factoryInfo),
        paymasterInfo: stakeOf(paymasterInfo),
        paymasterContext: returnInfo.paymasterContext
      }
    }
    if (outcome.status === "reverted") return yield* internal("simulateValidation reverted", outcome.data)
    const result = decodeFunctionResult({
      abi: entryPoint.simulations.abi,
      functionName: "simulateValidation",
      args,
      data: outcome.data
    } as never) as {
      readonly returnInfo: {
        readonly preOpGas: bigint
        readonly accountValidationData: bigint
        readonly paymasterValidationData: bigint
        readonly paymasterContext: Hex
      }
      readonly senderInfo: StakeInfo
      readonly factoryInfo: StakeInfo
      readonly paymasterInfo: StakeInfo
      readonly aggregatorInfo: { readonly stakeInfo: StakeInfo }
    }
    const account = unpackValidationData(result.returnInfo.accountValidationData)
    const paymaster = unpackValidationData(result.returnInfo.paymasterValidationData)
    return {
      preOpGas: result.returnInfo.preOpGas,
      accountSigFailed: account.sigFailed,
      paymasterSigFailed: paymaster.sigFailed,
      aggregator: account.aggregator,
      ...intersect(account, paymaster),
      senderInfo: stakeOf(result.senderInfo),
      factoryInfo: stakeOf(result.factoryInfo),
      paymasterInfo: stakeOf(result.paymasterInfo),
      aggregatorInfo: stakeOf(result.aggregatorInfo.stakeInfo),
      paymasterContext: result.returnInfo.paymasterContext
    }
  })

/**
 * Runs the EntryPoint's `simulateValidation` for `op`, after `queued` ops of the same sender (v0.7+), with extra
 * `stateOverride` (a 7702 delegation). A FailedOp is the bundler error it names.
 *
 * @internal
 */
export const simulateValidation = (
  client: Client,
  entryPoint: EntryPoint,
  op: Operation,
  options?: {
    readonly queued?: ReadonlyArray<Operation> | undefined
    readonly stateOverride?: StateOverride | undefined
    /** Simulates at this block time instead of the latest block's (an `eth_call` block override). */
    readonly time?: bigint | undefined
  }
): Effect.Effect<ValidationResult, BundlerRpcError> =>
  Effect.gen(function*() {
    const override = { ...(yield* simulationOverride(client, entryPoint)), ...options?.stateOverride }
    const args = validationArgs(entryPoint, op, options?.queued)
    const outcome = yield* attempt(client, "eth_call", [
      simulationCall(entryPoint, "simulateValidation", args),
      "latest",
      override,
      ...(options?.time === undefined ? [] : [{ time: numberToHex(options.time) }])
    ])
    return yield* decodeValidation(entryPoint, args, outcome)
  })

/**
 * One call in a `callTracer` trace.
 *
 * @internal
 */
export interface TraceFrame {
  readonly to?: string | undefined
  readonly input: Hex
  readonly output?: Hex | undefined
  readonly gasUsed: Hex
  readonly error?: string | undefined
  readonly calls?: ReadonlyArray<TraceFrame> | undefined
}

/**
 * What `simulateHandleOp` measured: the gas before execution, the paymaster's measured limits (v0.7+), and the
 * execution call's frame.
 *
 * @internal
 */
export interface HandleOpResult {
  readonly preOpGas: bigint
  readonly paymasterVerificationGas: bigint
  readonly paymasterPostOpGas: bigint
  /** The account's execution call (`sender.call(callData)`), when there was one. */
  readonly execution: TraceFrame | undefined
}

const findExecution = (frame: TraceFrame, op: Operation): TraceFrame | undefined => {
  let found: TraceFrame | undefined
  const visit = (current: TraceFrame) => {
    if (current.to?.toLowerCase() === op.sender.toLowerCase() && current.input === op.callData) found = current
    for (const child of current.calls ?? []) visit(child)
  }
  visit(frame)
  return found
}

/**
 * Traces the EntryPoint's `simulateHandleOp` for `op` (with `callTracer`): validation, then execution. A FailedOp is
 * the bundler error it names; a failed execution is reported in `execution.error`, not as a failure.
 *
 * @internal
 */
export const simulateHandleOp = (
  client: Client,
  entryPoint: EntryPoint,
  op: Operation,
  options?: {
    readonly queued?: ReadonlyArray<Operation> | undefined
    readonly stateOverride?: StateOverride | undefined
  }
): Effect.Effect<HandleOpResult, BundlerRpcError> =>
  Effect.gen(function*() {
    const override = { ...(yield* simulationOverride(client, entryPoint)), ...options?.stateOverride }
    const struct = structOf(op, entryPoint.version)
    const args = entryPoint.simulations === undefined
      ? [struct, "0x0000000000000000000000000000000000000000", "0x"]
      : [(options?.queued ?? []).map((queued) => structOf(queued, entryPoint.version)), struct]
    const trace = yield* request<TraceFrame>(client, "debug_traceCall", [
      simulationCall(entryPoint, "simulateHandleOp", args),
      "latest",
      { tracer: "callTracer", stateOverrides: override }
    ])
    const outcome = unwrapSimulation(entryPoint, {
      status: trace.error === undefined ? "success" : "reverted",
      data: trace.output ?? "0x"
    })
    const failed = decodeFailedOp(entryPoint, outcome.data)
    if (failed !== undefined) return yield* failed
    const execution = findExecution(trace, op)

    if (entryPoint.simulations === undefined) {
      // v0.6 always reverts, with ExecutionResult.
      const decoded = tryDecodeError(entryPoint.abi, outcome.data)
      if (decoded?.errorName !== "ExecutionResult") {
        return yield* internal("simulateHandleOp gave no result", outcome.data)
      }
      return {
        preOpGas: decoded.args![0] as bigint,
        paymasterVerificationGas: BigInt(0),
        paymasterPostOpGas: BigInt(0),
        execution
      }
    }
    if (outcome.status === "reverted") {
      // The simulation contract reverts with CallPhaseReverted when the account's call fails.
      const decoded = tryDecodeError(entryPoint.simulations.abi, outcome.data)
      if (decoded?.errorName !== "CallPhaseReverted") return yield* internal("simulateHandleOp reverted", outcome.data)
      return {
        preOpGas: BigInt(0),
        paymasterVerificationGas: BigInt(0),
        paymasterPostOpGas: BigInt(0),
        execution: {
          ...(execution ?? { input: op.callData, gasUsed: "0x0" }),
          error: "execution reverted",
          output: decoded.args![0] as Hex
        }
      }
    }
    const result = decodeFunctionResult({
      abi: entryPoint.simulations.abi,
      functionName: "simulateHandleOp",
      args,
      data: outcome.data
    } as never) as {
      readonly preOpGas: bigint
      readonly paymasterVerificationGasLimit: bigint
      readonly paymasterPostOpGasLimit: bigint
    }
    return {
      preOpGas: result.preOpGas,
      paymasterVerificationGas: result.paymasterVerificationGasLimit,
      paymasterPostOpGas: result.paymasterPostOpGasLimit,
      execution
    }
  })
