/**
 * What the dev bundler says when an operation breaks an ERC-7562 rule: `-32502` and a message naming the entity, what
 * it did and the rule ("must be staked" when its stake would allow it).
 *
 * @since 0.0.1
 */
import type { Hex } from "viem"

import type { RuleId, Violation, ViolationEntity } from "../../../DevBundler.ts"
import { codes } from "../errors.ts"

/**
 * What a violation is about.
 *
 * @internal
 */
export interface Detail {
  readonly opcode?: string | undefined
  readonly address?: Hex | undefined
  readonly slot?: Hex | undefined
  readonly access?: "read" | "write" | undefined
}

const inContract = (detail: Detail) => `${detail.access} of slot ${detail.slot} in ${detail.address}`

// The message of each rule. Every rule answers -32502, as bundler-spec-tests expects (stake or not).
const catalogue: Record<
  RuleId,
  { readonly text: (entity: ViolationEntity, detail: Detail) => string }
> = {
  "OP-011": { text: (entity, detail) => `${entity} uses banned opcode: ${detail.opcode}` },
  "OP-012": { text: (entity) => `${entity} uses banned opcode: GAS (not followed by a call)` },
  "OP-013": { text: (entity) => `${entity} uses banned opcode: an unassigned opcode` },
  "OP-020": {
    text: (entity, detail) => `${entity} reverts on out of gas in a call to ${detail.address}`
  },
  "OP-031": { text: (entity) => `${entity} uses banned opcode: CREATE2` },
  "OP-041": {
    text: (entity, detail) => `${entity} accesses ${detail.address}, which has no code, with ${detail.opcode}`
  },
  "OP-054": {
    text: (entity, detail) => `${entity} has forbidden ${detail.opcode} access to the EntryPoint`
  },
  "OP-061": { text: (entity, detail) => `${entity} has forbidden value call to ${detail.address}` },
  "OP-062": {
    text: (entity, detail) => `${entity} has forbidden call to precompile ${detail.address}`
  },
  "OP-080": { text: (entity, detail) => `${entity} uses banned opcode: ${detail.opcode} (unstaked)` },
  "STO-022": {
    text: (entity, detail) =>
      `factory must be staked: ${entity} has ${inContract(detail)}, associated with an account not deployed yet`
  },
  "STO-031": { text: (entity, detail) => `${entity} must be staked: ${inContract(detail)}` },
  "STO-032": { text: (entity, detail) => `${entity} must be staked: ${inContract(detail)}` },
  "STO-033": {
    text: (entity, detail) =>
      detail.access === "read"
        ? `${entity} must be staked: ${inContract(detail)}`
        : `${entity} has forbidden ${inContract(detail)}`
  },
  "EREP-040": {
    text: (_, detail) => `aggregator ${detail.address} must be staked: an aggregator always is`
  },
  "EREP-050": { text: () => "paymaster must be staked: an unstaked paymaster may not return a context" },
  "AUTH-030": {
    text: (entity, detail) => `${entity} accesses ${detail.address}, an EIP-7702 account that is not the sender`
  }
}

/**
 * The violation of `rule` by `entity`.
 *
 * @internal
 */
export const violation = (rule: RuleId, entity: ViolationEntity, detail: Detail = {}): Violation => {
  const entry = catalogue[rule]
  return { rule, entity, code: codes.opcodeValidation, message: `${entry.text(entity, detail)} (${rule})`, detail }
}
