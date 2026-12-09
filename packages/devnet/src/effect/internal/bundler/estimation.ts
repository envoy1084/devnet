/**
 * Gas estimation for user operations: measure once, verify once, and search only for a limit that verification
 * shows is short.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import {
  type AbiParameter,
  type Address,
  type Client,
  encodeAbiParameters,
  encodeFunctionData,
  type Hex,
  hexToBigInt,
  parseAbi,
  serializeTransaction,
  toBytes
} from "viem"

import { handleOps, type Operation, structOf } from "./codec.ts"
import type { EntryPoint } from "./entryPoints.ts"
import { type BundlerRpcError, BundlerRpcError as RpcError, codes } from "./errors.ts"
import { attempt } from "./node.ts"
import { type HandleOpResult, simulateHandleOp, type StateOverride } from "./simulation.ts"

/**
 * The limits `eth_estimateUserOperationGas` answers with.
 *
 * @internal
 */
export interface Estimate {
  readonly preVerificationGas: bigint
  readonly verificationGasLimit: bigint
  readonly callGasLimit: bigint
  readonly paymasterVerificationGasLimit: bigint | undefined
  readonly paymasterPostOpGasLimit: bigint | undefined
}

/**
 * Estimation settings: the margin added to measured values (0.1 is 10 %) and the binary search's iteration bound.
 */
interface EstimationOptions {
  readonly margin: number
  readonly maxIterations: number
  /** Whether the chain charges EIP-7623's calldata floor (Prague and later). */
  readonly calldataFloor: boolean
}

const ceiling = BigInt(10_000_000)
const signatureSlack = BigInt(10_000)

const withMargin = (value: bigint, margin: number) => value + (value * BigInt(Math.round(margin * 1000))) / BigInt(1000)

// A 65-byte stand-in for an op that has no signature yet, so calldata costs count one.
const dummySignature: Hex = `0x${"ff".repeat(64)}1c`

/**
 * The probe: every limit at the ceiling and no pre-verification gas, with non-zero fees so the account pays its
 * prefund as the real op will (that payment is part of its validation gas).
 */
const probeOf = (op: Operation, entryPoint: EntryPoint): Operation => ({
  ...op,
  verificationGasLimit: ceiling,
  callGasLimit: ceiling,
  preVerificationGas: BigInt(0),
  maxFeePerGas: op.maxFeePerGas > BigInt(0) ? op.maxFeePerGas : BigInt(1_000_000_000),
  maxPriorityFeePerGas: op.maxPriorityFeePerGas > BigInt(0) ? op.maxPriorityFeePerGas : BigInt(1_000_000_000),
  ...(entryPoint.version !== "0.6" && op.paymaster !== undefined && op.paymaster !== null
    ? { paymasterVerificationGasLimit: ceiling, paymasterPostOpGasLimit: ceiling }
    : {})
} as Operation)

// Estimation funds the sender (and paymaster deposit checks see a funded sender) so the prefund never fails.
const fundedSender = (op: Operation, override: StateOverride | undefined): StateOverride => ({
  ...override,
  [op.sender]: { ...override?.[op.sender], balance: "0xc9f2c9cd04674edea40000000" }
})

const executionReverted = (frame: NonNullable<HandleOpResult["execution"]>) =>
  new RpcError({
    code: codes.executionReverted,
    message: `UserOperation reverted during simulation with reason: ${frame.output ?? frame.error}`,
    data: frame.output
  })

/**
 * Calldata gas of `data`: 4 per zero byte, 16 per non-zero byte, and EIP-7623's token count.
 *
 * @internal
 */
export const calldataCost = (data: Hex) => {
  let zeros = 0
  let nonZeros = 0
  for (const byte of toBytes(data)) {
    if (byte === 0) zeros++
    else nonZeros++
  }
  return { standard: BigInt(4 * zeros + 16 * nonZeros), tokens: BigInt(zeros + 4 * nonZeros) }
}

/**
 * The least pre-verification gas an op must carry (LIM-070), as eth-infinitism's bundler computes it over the encoded
 * op: 21,000 shared by the expected bundle size, 18,300 per op and 4 per word, plus its calldata, or EIP-7623's floor
 * less the gas the op's validation and a tenth of its call pay for, whichever is more.
 *
 * @internal
 */
export const minimumPreVerificationGas = (
  op: Operation,
  entryPoint: EntryPoint,
  options: { readonly calldataFloor: boolean; readonly expectedBundleSize: number }
): bigint => {
  const bundleCall = entryPoint.abi.find((item) => item.type === "function" && item.name === "handleOps") as {
    readonly inputs: ReadonlyArray<{ readonly components: ReadonlyArray<AbiParameter> }>
  }
  const encoded = encodeAbiParameters(
    [{ type: "tuple", components: bundleCall.inputs[0]!.components }],
    [structOf(op, entryPoint.version)] as never
  )
  const cost = calldataCost(encoded)
  const words = BigInt(Math.ceil((encoded.length - 2) / 64))
  const base = BigInt(Math.ceil(21_000 / Math.max(1, options.expectedBundleSize))) + BigInt(18_300) +
    BigInt(4) * words
  if (!options.calldataFloor) return base + cost.standard
  const limits = op as Operation & { readonly paymasterVerificationGasLimit?: bigint | undefined }
  const execution = op.verificationGasLimit + (limits.paymasterVerificationGasLimit ?? BigInt(0)) +
    op.callGasLimit / BigInt(10)
  const floor = BigInt(10) * cost.tokens - execution
  return base + (floor > cost.standard ? floor : cost.standard)
}

/**
 * Pre-verification gas: eth-infinitism's constants over the op's `handleOps` calldata (fixed 21,000 for a one-op
 * bundle, 18,300 per op, 4 per word), plus the EIP-7623 floor's shortfall when the chain charges it, and the L1 data
 * fee on OP Stack chains.
 *
 * @internal
 */
export const preVerificationGas = (
  client: Client,
  op: Operation,
  entryPoint: EntryPoint,
  options: { readonly calldataFloor: boolean; readonly executionGas: bigint; readonly feePerGas: bigint }
): Effect.Effect<bigint, BundlerRpcError> =>
  Effect.gen(function*() {
    const signed = op.signature === "0x" ? { ...op, signature: dummySignature } : op
    const calldata = handleOps([signed], entryPoint, "0x0000000000000000000000000000000000000001")
    const cost = calldataCost(calldata)
    const words = BigInt(Math.ceil((calldata.length - 2) / 64))
    let gas = BigInt(21_000) + BigInt(18_300) + BigInt(4) * words + cost.standard
    if (options.calldataFloor) {
      const floor = BigInt(21_000) + BigInt(10) * cost.tokens
      const paid = BigInt(21_000) + cost.standard + options.executionGas
      if (floor > paid) gas += floor - paid
    }
    gas += yield* l1FeeGas(client, calldata, entryPoint.address, options.feePerGas)
    return gas
  })

const gasPriceOracle: Address = "0x420000000000000000000000000000000000000F"
const oracleAbi = parseAbi(["function getL1Fee(bytes) view returns (uint256)"])

// On OP Stack chains the bundle pays an L1 data fee; the op covers its share as gas at its fee per gas. Whether the
// oracle exists is not cached: anvil's OP mode has no predeploy, so a test may set its code and a revert remove it.
// A call to an address without code answers "0x": no fee.
const l1FeeGas = Effect.fnUntraced(function*(client: Client, calldata: Hex, entryPoint: Address, feePerGas: bigint) {
  const serialized = serializeTransaction({ to: entryPoint, data: calldata, type: "eip1559", chainId: 1, nonce: 0 })
  const outcome = yield* attempt(client, "eth_call", [
    {
      to: gasPriceOracle,
      data: encodeFunctionData({ abi: oracleAbi, functionName: "getL1Fee", args: [serialized] })
    },
    "latest"
  ])
  if (outcome.status !== "success" || outcome.data === "0x") return BigInt(0)
  const fee = hexToBigInt(outcome.data)
  const price = feePerGas > BigInt(0) ? feePerGas : BigInt(1)
  return fee / price + (fee % price === BigInt(0) ? BigInt(0) : BigInt(1))
})

type Field = "verification" | "call" | "paymasterVerification"

// The limit a FailedOp reason (or an out-of-gas execution) says is short.
const shortField = (error: BundlerRpcError | undefined, result: HandleOpResult | undefined): Field | undefined => {
  if (error !== undefined) {
    const code = /AA(\d\d)/.exec(error.message)?.[1]
    if (code === "33" || code === "36") return "paymasterVerification"
    if (code !== undefined && ["13", "23", "26", "40", "41", "51"].includes(code)) return "verification"
    return undefined
  }
  // The probe's execution succeeded with all the gas there is: if it fails now, its gas is short (out of gas, or code
  // that checks `gasleft()`).
  if (result?.execution?.error !== undefined) return "call"
  return undefined
}

/**
 * Estimates the limits of `op`.
 *
 * **Details**
 *
 * 1. Probe: trace `simulateHandleOp` with every limit at 10,000,000 and no fees: `preOpGas`, the paymaster's measured
 *    limits and the execution frame. An execution revert is `-32521` with its data; a FailedOp, its code.
 * 2. Limits: verification = preOpGas without the paymaster's share, call = the execution's gas × 64/63, each with the
 *    margin.
 * 3. Verify with exactly those limits; on a short limit, bisect that one between the estimate and the ceiling.
 * 4. Pre-verification gas from the calldata (with the EIP-7623 floor and the L1 fee).
 *
 * @internal
 */
export const estimate = (
  client: Client,
  entryPoint: EntryPoint,
  op: Operation,
  options: EstimationOptions & { readonly stateOverride?: StateOverride | undefined }
): Effect.Effect<Estimate, BundlerRpcError> =>
  Effect.gen(function*() {
    const stateOverride = fundedSender(op, options.stateOverride)
    const simulate = (candidate: Operation) => simulateHandleOp(client, entryPoint, candidate, { stateOverride })
    const probe = yield* simulate(probeOf(op, entryPoint))
    if (probe.execution?.error !== undefined) return yield* executionReverted(probe.execution)

    const hasPaymaster = entryPoint.version !== "0.6" && op.paymaster !== undefined && op.paymaster !== null
    const executionGas = probe.execution === undefined ? BigInt(0) : hexToBigInt(probe.execution.gasUsed)
    const accountShare = probe.preOpGas > probe.paymasterVerificationGas
      ? probe.preOpGas - probe.paymasterVerificationGas
      : BigInt(0)
    let limits = {
      // Validation ran with stub signatures, which can take a cheaper path than real ones (a failed check that returns
      // early, a first-use setup a 7702 account skips): 10,000 gas more covers it where a relative margin of a small
      // sponsored validation does not.
      // The simulation reports a paymaster limit, not the gas it used, and for a paymaster that deploys code it can
      // exceed the whole of preOpGas: the account's share is then zero, and the check below raises it if short.
      verification: withMargin(accountShare + signatureSlack, options.margin),
      call: withMargin((executionGas * BigInt(64)) / BigInt(63) + BigInt(10_000), options.margin),
      paymasterVerification: withMargin(probe.paymasterVerificationGas + signatureSlack, options.margin),
      paymasterPostOp: withMargin(probe.paymasterPostOpGas, options.margin)
    }
    const candidateOf = (current: typeof limits): Operation => ({
      ...probeOf(op, entryPoint),
      verificationGasLimit: current.verification,
      callGasLimit: current.call,
      ...(hasPaymaster
        ? {
          paymasterVerificationGasLimit: current.paymasterVerification,
          paymasterPostOpGasLimit: current.paymasterPostOp
        }
        : {})
    } as Operation)

    const check = (current: typeof limits) =>
      Effect.result(simulate(candidateOf(current))).pipe(
        Effect.map((result) =>
          result._tag === "Success"
            ? shortField(undefined, result.success)
            : shortField(result.failure, undefined) ?? result.failure
        )
      )

    const verdict = yield* check(limits)
    if (verdict instanceof RpcError) return yield* verdict
    if (verdict !== undefined) {
      // Gas-left-dependent code: bisect the short limit until it is within 1 % of the smallest that passes.
      let low = limits[verdict]
      let high = ceiling
      const passes = (value: bigint) =>
        Effect.map(check({ ...limits, [verdict]: value }), (outcome) =>
          outcome !== verdict && !(outcome instanceof RpcError))
      if (!(yield* passes(high))) {
        return yield* new RpcError({
          code: codes.executionReverted,
          message: `UserOperation cannot succeed: its ${verdict} gas runs out even at ${ceiling}`
        })
      }
      for (let iteration = 0; iteration < options.maxIterations && high - low > high / BigInt(100); iteration++) {
        const middle = (low + high) / BigInt(2)
        if (yield* passes(middle)) {
          high = middle
        } else low = middle
      }
      limits = { ...limits, [verdict]: withMargin(high, options.margin) }
    }

    const preVerification = yield* preVerificationGas(
      client,
      { ...op, ...candidateOf(limits), signature: op.signature } as Operation,
      entryPoint,
      {
        calldataFloor: options.calldataFloor,
        executionGas: probe.preOpGas + executionGas,
        feePerGas: op.maxFeePerGas
      }
    )
    return {
      preVerificationGas: preVerification,
      verificationGasLimit: limits.verification,
      callGasLimit: limits.call,
      paymasterVerificationGasLimit: hasPaymaster ? limits.paymasterVerification : undefined,
      paymasterPostOpGasLimit: hasPaymaster ? limits.paymasterPostOp : undefined
    }
  })
