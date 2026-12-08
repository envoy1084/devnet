/**
 * Signature aggregation (ERC-4337): an operation whose account names an aggregator carries, in the bundle, the
 * signature the aggregator's `validateUserOpSignature` returns; a bundle groups its operations by aggregator, each
 * group signed by `aggregateSignatures` over its operations, and goes to `handleAggregatedOps`.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import {
  type Abi,
  type Address,
  type Client,
  decodeFunctionResult,
  encodeFunctionData,
  type Hex,
  parseAbi,
  zeroAddress
} from "viem"

import { factoryOf, handleOps, hashOf, type Operation, paymasterOf, structOf } from "./codec.ts"
import type { EntryPoint } from "./entryPoints.ts"
import { type BundlerRpcError, BundlerRpcError as RpcError, codes } from "./errors.ts"
import { attempt, request } from "./node.ts"
import {
  intersect,
  type StakeInfo,
  type StateOverride,
  unpackValidationData,
  type ValidationResult
} from "./simulation.ts"

/**
 * An aggregated operation's aggregator, and the signature it carries in the bundle.
 *
 * @internal
 */
export interface Aggregation {
  readonly aggregator: Address
  readonly signature: Hex
}

const v06Op =
  "(address sender,uint256 nonce,bytes initCode,bytes callData,uint256 callGasLimit,uint256 verificationGasLimit,uint256 preVerificationGas,uint256 maxFeePerGas,uint256 maxPriorityFeePerGas,bytes paymasterAndData,bytes signature)"
const packedOp =
  "(address sender,uint256 nonce,bytes initCode,bytes callData,bytes32 accountGasLimits,uint256 preVerificationGas,bytes32 gasFees,bytes paymasterAndData,bytes signature)"

/**
 * `IAggregator` for an EntryPoint version.
 *
 * @internal
 */
export const aggregatorAbi = (entryPoint: EntryPoint): Abi => {
  const op = entryPoint.version === "0.6" ? v06Op : packedOp
  return parseAbi([
    `function validateUserOpSignature(${op} userOp) view returns (bytes)`,
    `function aggregateSignatures(${op}[] userOps) view returns (bytes)`
  ] as never)
}

const view = Effect.fnUntraced(function*(
  client: Client,
  entryPoint: EntryPoint,
  aggregator: Address,
  functionName: "validateUserOpSignature" | "aggregateSignatures",
  argument: unknown
) {
  const abi = aggregatorAbi(entryPoint)
  const outcome = yield* attempt(client, "eth_call", [
    { to: aggregator, data: encodeFunctionData({ abi, functionName, args: [argument] } as never) },
    "latest"
  ])
  if (outcome.status === "reverted") {
    return yield* new RpcError({
      code: codes.signatureFailed,
      message: `aggregator ${aggregator} refused the signature (${functionName} reverted)`,
      data: outcome.data
    })
  }
  return decodeFunctionResult({ abi, functionName, data: outcome.data } as never) as unknown as Hex
})

/**
 * The signature `op` carries in a bundle, from its aggregator.
 *
 * @internal
 */
export const userOpSignature = (
  client: Client,
  entryPoint: EntryPoint,
  aggregator: Address,
  op: Operation
): Effect.Effect<Hex, BundlerRpcError> =>
  view(client, entryPoint, aggregator, "validateUserOpSignature", structOf(op, entryPoint.version))

/**
 * The calldata of a bundle: `handleOps` when no operation is aggregated, otherwise `handleAggregatedOps` with a group
 * per aggregator (the unaggregated ones under the zero address), in the order `ordered` gives: a `FailedOp` index
 * counts in that order.
 *
 * @internal
 */
export const bundleCalldata = Effect.fnUntraced(function*<
  E extends { readonly op: Operation; readonly aggregation?: Aggregation | undefined }
>(client: Client, entryPoint: EntryPoint, entries: ReadonlyArray<E>, beneficiary: Address) {
  if (entries.every((entry) => entry.aggregation === undefined)) {
    return { data: handleOps(entries.map((entry) => entry.op), entryPoint, beneficiary), ordered: entries }
  }
  const groups = new Map<string, Array<E>>()
  for (const entry of entries) {
    const key = (entry.aggregation?.aggregator ?? zeroAddress).toLowerCase()
    groups.set(key, [...(groups.get(key) ?? []), entry])
  }
  const args = yield* Effect.forEach([...groups.entries()], ([aggregator, members]) =>
    Effect.gen(function*() {
      const ops = members.map((entry) =>
        entry.aggregation === undefined ? entry.op : { ...entry.op, signature: entry.aggregation.signature }
      )
      const structs = ops.map((op) => structOf(op, entryPoint.version))
      return {
        userOps: structs,
        aggregator,
        signature: aggregator === zeroAddress
          ? "0x"
          : yield* view(client, entryPoint, aggregator as Address, "aggregateSignatures", structs)
      }
    }))
  return {
    data: encodeFunctionData({
      abi: entryPoint.abi,
      functionName: "handleAggregatedOps",
      args: [args, beneficiary]
    } as never),
    ordered: [...groups.values()].flat()
  }
})

const entityAbi = parseAbi([
  `function validateUserOp(${packedOp} userOp, bytes32 userOpHash, uint256 missingAccountFunds) returns (uint256)`,
  `function validatePaymasterUserOp(${packedOp} userOp, bytes32 userOpHash, uint256 maxCost) returns (bytes, uint256)`
] as never)

// What an entity's validation answers when the EntryPoint calls it, outside any simulation.
const askEntity = Effect.fnUntraced(function*(
  client: Client,
  entryPoint: EntryPoint,
  to: Address,
  functionName: "validateUserOp" | "validatePaymasterUserOp",
  args: ReadonlyArray<unknown>,
  stateOverride: StateOverride
) {
  const outcome = yield* attempt(client, "eth_call", [
    { from: entryPoint.address, to, data: encodeFunctionData({ abi: entityAbi, functionName, args } as never) },
    "latest",
    stateOverride
  ])
  return outcome.status === "success"
    ? decodeFunctionResult({ abi: entityAbi, functionName, data: outcome.data } as never) as unknown
    : undefined
})

const stakeOf = Effect.fnUntraced(function*(client: Client, entryPoint: EntryPoint, address: Address | undefined) {
  if (address === undefined) return { stake: BigInt(0), unstakeDelaySec: BigInt(0) } satisfies StakeInfo
  const info = decodeFunctionResult({
    abi: entryPoint.abi,
    functionName: "getDepositInfo",
    data: yield* request<Hex>(client, "eth_call", [
      {
        to: entryPoint.address,
        data: encodeFunctionData({ abi: entryPoint.abi, functionName: "getDepositInfo", args: [address] } as never)
      },
      "latest"
    ])
  } as never) as unknown as { readonly stake: bigint; readonly unstakeDelaySec: number | bigint }
  return { stake: info.stake, unstakeDelaySec: BigInt(info.unstakeDelaySec) } satisfies StakeInfo
})

/**
 * The validation result of an aggregated op on EntryPoint v0.7+, whose simulation (Alto's EntryPointSimulations)
 * validates it, then refuses it with `AA24` because it expects no aggregator: rebuilt from what the deployed account
 * and the paymaster answer the EntryPoint, and the EntryPoint's stakes. `undefined` when the op is not aggregated (the
 * `AA24` stands) or its account is not deployed yet.
 *
 * @internal
 */
export const aggregatedValidation = Effect.fnUntraced(function*(
  client: Client,
  entryPoint: EntryPoint,
  op: Operation,
  stateOverride: StateOverride = {}
) {
  if (entryPoint.version === "0.6" || factoryOf(op) !== undefined) return undefined
  const chainId = Number(yield* request<Hex>(client, "eth_chainId"))
  const struct = structOf(op, entryPoint.version)
  const hash = hashOf(op, entryPoint, chainId)
  const accountData = yield* askEntity(
    client,
    entryPoint,
    op.sender,
    "validateUserOp",
    [struct, hash, BigInt(0)],
    stateOverride
  )
  if (typeof accountData !== "bigint") return undefined
  const account = unpackValidationData(accountData)
  if (account.aggregator === undefined) return undefined
  const paymaster = paymasterOf(op) as Address | undefined
  const answer = paymaster === undefined
    ? undefined
    : (yield* askEntity(
      client,
      entryPoint,
      paymaster,
      "validatePaymasterUserOp",
      [struct, hash, BigInt(0)],
      stateOverride
    )) as
      | readonly [Hex, bigint]
      | undefined
  const paymasterData = unpackValidationData(answer?.[1] ?? BigInt(0))
  return {
    preOpGas: BigInt(0),
    accountSigFailed: false,
    paymasterSigFailed: paymasterData.sigFailed,
    aggregator: account.aggregator,
    ...intersect(account, paymasterData),
    senderInfo: yield* stakeOf(client, entryPoint, op.sender),
    factoryInfo: yield* stakeOf(client, entryPoint, undefined),
    paymasterInfo: yield* stakeOf(client, entryPoint, paymaster),
    aggregatorInfo: yield* stakeOf(client, entryPoint, account.aggregator),
    paymasterContext: answer?.[0] ?? "0x"
  } satisfies ValidationResult
})

/**
 * `simulation`, with an aggregated op's `AA24` replaced by `aggregatedValidation`'s result.
 *
 * @internal
 */
export const recoverAggregated = (
  client: Client,
  entryPoint: EntryPoint,
  op: Operation,
  stateOverride: StateOverride | undefined
) =>
<E, R>(simulation: Effect.Effect<ValidationResult, BundlerRpcError | E, R>) =>
  simulation.pipe(
    Effect.catchIf(
      (error): error is BundlerRpcError => error instanceof RpcError && error.message === "AA24 signature error",
      (error) =>
        Effect.flatMap(
          aggregatedValidation(client, entryPoint, op, stateOverride),
          (result) => (result === undefined ? Effect.fail(error) : Effect.succeed(result))
        )
    )
  )
