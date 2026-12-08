/**
 * The second validation, when a bundle is built: the code of every address the first one visited is unchanged
 * (COD-010), the validation still passes with the same rules, and the paymaster's context keeps its size (EREP-055).
 * What fails leaves the bundle, and the entity to blame is found here.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import { type Client, concat, type Hex, pad } from "viem"

import { factoryOf, type Operation, paymasterOf } from "../codec.ts"
import type { EntryPoint } from "../entryPoints.ts"
import type { Admitted } from "../mempool.ts"
import { request } from "../node.ts"
import type { StateOverride } from "../simulation.ts"
import { checkValidation, type Compliance } from "./check.ts"

type Role = "account" | "factory" | "paymaster" | "aggregator"

// EXTCODEHASH of each 32-byte word of the calldata, returned in the same order (hand-assembled, run by state override):
//   0x00 PUSH1 0; 0x02 JUMPDEST; DUP1 CALLDATASIZE GT ISZERO PUSH1 0x15 JUMPI;
//   DUP1 CALLDATALOAD EXTCODEHASH DUP2 MSTORE; PUSH1 32 ADD; PUSH1 0x02 JUMP;
//   0x15 JUMPDEST; CALLDATASIZE PUSH1 0 RETURN
const hasherCode: Hex = "0x60005b8036111560155780353f81526020016002565b366000f3"
const hasher: Hex = "0x000000000000000000000000000000000000c0d1"

/**
 * The code hashes of `addresses` now, in one `eth_call` (`stateOverride` keeps a 7702 delegation in place).
 *
 * @internal
 */
export const codeHashesOf = (
  client: Client,
  addresses: ReadonlyArray<Hex>,
  stateOverride: StateOverride = {}
) =>
  addresses.length === 0
    ? Effect.succeed([] as ReadonlyArray<Hex>)
    : Effect.map(
      request<Hex>(client, "eth_call", [
        { to: hasher, data: concat(addresses.map((address) => pad(address))) },
        "latest",
        { ...stateOverride, [hasher]: { code: hasherCode } }
      ]),
      (data) =>
        Array.from(
          { length: addresses.length },
          (_, index) => `0x${data.slice(2 + index * 64, 66 + index * 64)}` as Hex
        )
    )

/**
 * Who failed: an EntryPoint reason's `AA1x` is the factory's, `AA2x` the account's, `AA3x` the paymaster's; a rule's
 * entity is its own. An account failing with a staked factory is the factory's (EREP-020).
 *
 * @internal
 */
export const blamed = (op: Operation, staked: Admitted["staked"], failure: string | Role): Role | undefined => {
  const digit = failure === "account" || failure === "factory" || failure === "paymaster" || failure === "aggregator"
    ? undefined
    : /AA(\d)\d/.exec(failure)?.[1]
  const role: Role | undefined = digit === undefined
    ? (failure as Role)
    : digit === "1"
    ? "factory"
    : digit === "2"
    ? "account"
    : digit === "3"
    ? "paymaster"
    : undefined
  if (role === "account" && factoryOf(op) !== undefined && staked.factory) return "factory"
  return role
}

/**
 * Why an op leaves the bundle at its second validation, and who failed.
 *
 * @internal
 */
export interface Dropped {
  readonly reason: string
  /** `rule`: a broken rule or changed code; `entrypoint`: the EntryPoint refused it; `context`: EREP-055. */
  readonly kind: "rule" | "entrypoint" | "context"
  readonly blamed: Role | undefined
}

/**
 * Runs the second validation of one admitted op; `undefined` when it still passes.
 *
 * @internal
 */
export const revalidate = Effect.fnUntraced(function*(
  client: Client,
  entryPoint: EntryPoint,
  op: Operation,
  admitted: Admitted,
  compliance: Compliance,
  stateOverride: StateOverride | undefined
) {
  const now = yield* codeHashesOf(client, admitted.codeHashes.map((entry) => entry.address), stateOverride)
  const changed = admitted.codeHashes.find((entry, index) => entry.hash !== now[index])
  if (changed !== undefined) {
    return {
      reason: `the code of ${changed.address}, visited by the ${changed.entity}, changed since validation (COD-010)`,
      kind: "rule",
      blamed: blamed(op, admitted.staked, changed.entity)
    } satisfies Dropped
  }
  const checked = yield* Effect.result(checkValidation(client, entryPoint, op, compliance, { stateOverride }))
  if (checked._tag === "Failure") {
    return {
      reason: checked.failure.message,
      kind: "entrypoint",
      blamed: blamed(op, admitted.staked, checked.failure.message)
    } satisfies Dropped
  }
  const [violation] = checked.success.violations
  if (violation !== undefined) {
    return {
      reason: violation.message,
      kind: "rule",
      blamed: blamed(op, admitted.staked, violation.entity)
    } satisfies Dropped
  }
  const contextSize = (checked.success.result.paymasterContext.length - 2) / 2
  if (paymasterOf(op) !== undefined && contextSize !== admitted.contextSize) {
    return {
      reason: `the paymaster's context changed size from ${admitted.contextSize} to ${contextSize} bytes (EREP-055)`,
      kind: "context",
      blamed: "paymaster"
    } satisfies Dropped
  }
  return undefined
})
