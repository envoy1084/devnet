/**
 * What the dev bundler says when an operation breaks an ERC-7562 rule: the ERC-7769 code and a message naming the
 * entity, what it did and the rule. A rule the entity's stake would lift answers `-32505` ("must be staked"); any
 * other `-32502`.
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

// The message of each rule, and whether staking the entity would allow what it did.
const catalogue: Record<
  RuleId,
  { readonly stake: boolean; readonly text: (entity: ViolationEntity, detail: Detail) => string }
> = {
  "OP-011": { stake: false, text: (entity, detail) => `${entity} uses banned opcode: ${detail.opcode}` },
  "OP-012": { stake: false, text: (entity) => `${entity} uses banned opcode: GAS (not followed by a call)` },
  "OP-013": { stake: false, text: (entity) => `${entity} uses banned opcode: an unassigned opcode` },
  "OP-020": {
    stake: false,
    text: (entity, detail) => `${entity} reverts on out of gas in a call to ${detail.address}`
  },
  "OP-031": { stake: false, text: (entity) => `${entity} uses banned opcode: CREATE2` },
  "OP-041": {
    stake: false,
    text: (entity, detail) => `${entity} accesses ${detail.address}, which has no code, with ${detail.opcode}`
  },
  "OP-054": {
    stake: false,
    text: (entity, detail) => `${entity} has forbidden ${detail.opcode} access to the EntryPoint`
  },
  "OP-061": { stake: false, text: (entity, detail) => `${entity} has forbidden value call to ${detail.address}` },
  "OP-062": {
    stake: false,
    text: (entity, detail) => `${entity} has forbidden call to precompile ${detail.address}`
  },
  "OP-080": { stake: true, text: (entity, detail) => `${entity} must be staked to use opcode ${detail.opcode}` },
  "STO-022": {
    stake: true,
    text: (entity, detail) =>
      `factory must be staked: ${entity} has ${inContract(detail)}, associated with an account not deployed yet`
  },
  "STO-031": { stake: true, text: (entity, detail) => `${entity} must be staked: ${inContract(detail)}` },
  "STO-032": { stake: true, text: (entity, detail) => `${entity} must be staked: ${inContract(detail)}` },
  "STO-033": {
    stake: true,
    text: (entity, detail) =>
      detail.access === "read"
        ? `${entity} must be staked: ${inContract(detail)}`
        : `${entity} has forbidden ${inContract(detail)}`
  },
  "EREP-040": {
    stake: true,
    text: (_, detail) => `aggregator ${detail.address} must be staked: an aggregator always is`
  },
  "EREP-050": { stake: true, text: () => "paymaster must be staked: an unstaked paymaster may not return a context" },
  "AUTH-030": {
    stake: false,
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
  // A write to a non-entity contract's storage is forbidden whatever the stake (STO-033 allows reads only).
  const stake = entry.stake && !(rule === "STO-033" && detail.access === "write")
  return {
    rule,
    entity,
    code: stake ? codes.insufficientStake : codes.opcodeValidation,
    message: `${entry.text(entity, detail)} (${rule})`,
    detail
  }
}
