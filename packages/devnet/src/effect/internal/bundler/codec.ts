/**
 * User operations between their RPC form, viem's form and the EntryPoint's struct, per EntryPoint version.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, type Hex, isAddress, isHex } from "viem"
import {
  formatUserOperation,
  formatUserOperationRequest,
  getUserOperationHash,
  type RpcUserOperation,
  toPackedUserOperation,
  type UserOperation
} from "viem/account-abstraction"

import type { EntryPoint, Version } from "./entryPoints.ts"
import { type BundlerRpcError, invalidParams } from "./errors.ts"

/**
 * A user operation of any version, as viem shapes it.
 *
 * @internal
 */
export type Operation = UserOperation

const quantities = [
  "nonce",
  "callGasLimit",
  "verificationGasLimit",
  "preVerificationGas",
  "maxFeePerGas",
  "maxPriorityFeePerGas",
  "paymasterVerificationGasLimit",
  "paymasterPostOpGasLimit"
] as const

const gasFields = [
  "callGasLimit",
  "verificationGasLimit",
  "preVerificationGas",
  "maxFeePerGas",
  "maxPriorityFeePerGas"
] as const

const isQuantity = (value: unknown) => typeof value === "string" && /^0x[0-9a-fA-F]+$/.test(value)
const isData = (value: unknown) => typeof value === "string" && isHex(value)

/**
 * viem's `formatUserOperation`, reading `eip7702Auth` into `authorization` as viem does only from 2.58.10: with an
 * older viem the op loses its delegation, and simulations see an EOA without code (AA20).
 *
 * @internal
 */
export const fromRpc = (op: RpcUserOperation): Operation => {
  const { eip7702Auth, ...rest } = op
  const formatted = formatUserOperation(rest as RpcUserOperation)
  if (eip7702Auth === undefined || eip7702Auth === null) return formatted
  return {
    ...formatted,
    authorization: {
      address: eip7702Auth.address,
      chainId: Number(eip7702Auth.chainId),
      nonce: Number(eip7702Auth.nonce),
      r: eip7702Auth.r,
      s: eip7702Auth.s,
      yParity: Number(eip7702Auth.yParity)
    }
  }
}

/**
 * Decodes an RPC user operation for `entryPoint`; `estimating` lets gas and fee fields be absent (they count as 0).
 * Anything malformed is `-32602`.
 *
 * @internal
 */
export const decode = (
  raw: unknown,
  entryPoint: EntryPoint,
  options?: { readonly estimating?: boolean | undefined }
): Effect.Effect<Operation, BundlerRpcError> =>
  Effect.suspend(() => {
    if (typeof raw !== "object" || raw === null) {
      return Effect.fail(invalidParams("the user operation is not an object"))
    }
    const op = { ...(raw as Record<string, unknown>) }
    const missing = (field: string) => Effect.fail(invalidParams(`the user operation has no ${field}`))
    if (typeof op.sender !== "string" || !isAddress(op.sender, { strict: false })) {
      return Effect.fail(invalidParams("sender is not an address"))
    }
    if (!isQuantity(op.nonce)) return missing("nonce")
    if (!isData(op.callData)) return missing("callData")
    for (const field of gasFields) {
      if (op[field] === undefined && options?.estimating === true) op[field] = "0x0"
      if (!isQuantity(op[field])) return missing(field)
    }
    if (op.signature === undefined && options?.estimating === true) op.signature = "0x"
    if (!isData(op.signature)) return missing("signature")
    if (entryPoint.version === "0.6") {
      if (op.initCode === undefined) op.initCode = "0x"
      if (op.paymasterAndData === undefined) op.paymasterAndData = "0x"
      if (!isData(op.initCode) || !isData(op.paymasterAndData)) {
        return Effect.fail(invalidParams("initCode or paymasterAndData is not hex"))
      }
      if (op.eip7702Auth !== undefined) return Effect.fail(invalidParams("EntryPoint v0.6 takes no eip7702Auth"))
    } else {
      for (const field of ["factory", "paymaster"] as const) {
        // An EIP-7702 op names its factory with the 0x7702 marker (viem sends it unpadded).
        if (field === "factory" && typeof op.factory === "string" && /^0x7702(0{36})?$/i.test(op.factory)) continue
        if (op[field] !== undefined && op[field] !== null && !isAddress(String(op[field]), { strict: false })) {
          return Effect.fail(invalidParams(`${field} is not an address`))
        }
      }
      if (op.paymaster !== undefined && op.paymaster !== null) {
        if (op.paymasterVerificationGasLimit === undefined && options?.estimating === true) {
          op.paymasterVerificationGasLimit = "0x0"
        }
        if (op.paymasterPostOpGasLimit === undefined && options?.estimating === true) op.paymasterPostOpGasLimit = "0x0"
      }
    }
    for (const field of quantities) {
      if (op[field] !== undefined && op[field] !== null && !isQuantity(op[field])) {
        return Effect.fail(invalidParams(`${field} is not a quantity`))
      }
    }
    // The EntryPoint reads the 7702 marker as initCode's first 20 bytes, and viem packs an unpadded factory as it is:
    // alone, "0x7702" reads right (calldata is zero-padded); followed by factoryData, it must be padded.
    if (
      typeof op.factory === "string" && /^0x7702$/i.test(op.factory) &&
      typeof op.factoryData === "string" && op.factoryData !== "0x"
    ) {
      op.factory = "0x7702000000000000000000000000000000000000"
    }
    const decoded = fromRpc(op as unknown as RpcUserOperation)
    // viem's formatter only converts quantities that are non-zero strings; make every one a bigint.
    for (const field of quantities) {
      const value = (decoded as Record<string, unknown>)[field]
      if (typeof value === "string") (decoded as Record<string, unknown>)[field] = BigInt(value)
    }
    return Effect.succeed(decoded)
  })

/**
 * A user operation in RPC form.
 *
 * @internal
 */
export const encode = (op: Operation): RpcUserOperation => formatUserOperationRequest(op)

/**
 * The user operation hash for `entryPoint` on chain `chainId` (EIP-712 for v0.8+, with any 7702 delegate).
 *
 * @internal
 */
export const hashOf = (op: Operation, entryPoint: EntryPoint, chainId: number): Hex =>
  getUserOperationHash({
    userOperation: op,
    entryPointAddress: entryPoint.address,
    entryPointVersion: entryPoint.version,
    chainId
  } as never)

/**
 * The struct the EntryPoint takes: the op itself for v0.6, packed for v0.7+.
 *
 * @internal
 */
export const structOf = (op: Operation, version: Version): unknown =>
  version === "0.6" ? op : toPackedUserOperation(op as UserOperation<"0.7">)

/**
 * The calldata of `handleOps(ops, beneficiary)`.
 *
 * @internal
 */
export const handleOps = (ops: ReadonlyArray<Operation>, entryPoint: EntryPoint, beneficiary: Address): Hex =>
  encodeFunctionData({
    abi: entryPoint.abi,
    functionName: "handleOps",
    args: [ops.map((op) => structOf(op, entryPoint.version)), beneficiary]
  } as never)

/**
 * The 2D nonce of an op: its key (high 192 bits) and its sequence (low 64 bits).
 *
 * @internal
 */
export const nonceOf = (op: Operation) => ({
  key: op.nonce >> BigInt(64),
  sequence: op.nonce & ((BigInt(1) << BigInt(64)) - BigInt(1))
})

const addressIn = (data: Hex | null | undefined): Hex | undefined =>
  data === undefined || data === null || data.length < 42 ? undefined : (data.slice(0, 42).toLowerCase() as Hex)

/**
 * An op's factory, lowercase: `factory` (v0.7+) or the head of `initCode` (v0.6).
 *
 * @internal
 */
export const factoryOf = (op: Operation): Hex | undefined =>
  addressIn((op as { readonly factory?: Hex | null }).factory ?? (op as { readonly initCode?: Hex }).initCode)

/**
 * An op's paymaster, lowercase: `paymaster` (v0.7+) or the head of `paymasterAndData` (v0.6).
 *
 * @internal
 */
export const paymasterOf = (op: Operation): Hex | undefined =>
  addressIn(
    (op as { readonly paymaster?: Hex | null }).paymaster ??
      (op as { readonly paymasterAndData?: Hex }).paymasterAndData
  )
