/**
 * ERC-7562's validation rules over a traced validation: opcodes (OP-0xx), storage (STO-0xx), the paymaster's context
 * (EREP-050) and EIP-7702 accounts (AUTH-030). A pure function of the trace and what validation reported.
 *
 * @since 0.0.1
 */
import { type Hex, toFunctionSelector } from "viem"

import type { RuleId, Violation } from "../../../DevBundler.ts"
import { associatedBases, isAssociated } from "./associated.ts"
import { type Detail, violation } from "./messages.ts"
import type { Entity, Frame, Phase, ValidationTrace } from "./trace.ts"

/**
 * What the rules need besides the trace. Addresses are lowercase.
 *
 * @internal
 */
export interface RuleContext {
  readonly entryPoint: Hex
  readonly sender: Hex
  readonly factory: Hex | undefined
  readonly paymaster: Hex | undefined
  readonly aggregator?: Hex | undefined
  readonly staked: Readonly<Record<Entity, boolean>>
  /** The sender existed before the operation (no factory). */
  readonly senderExists: boolean
  /** The precompiles validation may call (OP-062). */
  readonly precompiles: ReadonlySet<bigint>
  readonly paymasterContext: Hex
}

// OP-011; CREATE is ruled on separately (OP-032, EREP-060).
const banned = new Set([
  "ORIGIN",
  "GASPRICE",
  "BLOCKHASH",
  "COINBASE",
  "TIMESTAMP",
  "NUMBER",
  "DIFFICULTY",
  "GASLIMIT",
  "BASEFEE",
  "BLOBHASH",
  "BLOBBASEFEE",
  "SETCODEFROM",
  "SLOTNUM",
  "INVALID",
  "SELFDESTRUCT"
])
const calls = new Set(["CALL", "STATICCALL", "DELEGATECALL", "CALLCODE"])
const depositTo = toFunctionSelector("depositTo(address)")
const incrementNonce = toFunctionSelector("incrementNonce(uint192)")
// Precompiles live at low addresses; a call there is ruled on by OP-062, not OP-041.
const precompileRange = BigInt(0xffff)

interface Access {
  readonly contract: Hex
  readonly slot: Hex
  write: boolean
}

const addressOf = (entity: Entity, context: RuleContext): Hex | undefined =>
  entity === "account"
    ? context.sender
    : entity === "factory"
    ? context.factory
    : entity === "paymaster"
    ? context.paymaster
    : context.aggregator

const phaseViolations = (
  phase: Phase,
  trace: ValidationTrace,
  context: RuleContext,
  bases: ReturnType<typeof associatedBases>
): ReadonlyArray<Violation> => {
  const { entity } = phase
  const found: Array<Violation> = []
  const report = (rule: RuleId, detail?: Detail, by: Entity = entity) => found.push(violation(rule, by, detail))
  const staked = context.staked[entity]
  const delegated = new Set(trace.delegated)
  const root = phase.frames[0]!
  // A staked factory, and the sender itself, may create contracts (EREP-060, EREP-061, OP-032).
  // The sender's own code may CREATE when the op has a factory (OP-032), in its constructor or its validation; a staked
  // factory, or the sender it deploys, may CREATE and CREATE2 (EREP-060, EREP-061).
  const stakedFactory = context.factory !== undefined && context.staked.factory
  const mayCreate = (creator: Hex, opcode: "CREATE" | "CREATE2") =>
    (stakedFactory && (entity === "factory" || creator === context.sender)) ||
    (opcode === "CREATE" && context.factory !== undefined && creator === context.sender)
  let deploymentLeft = entity === "factory"
  const accesses = new Map<string, Access>()
  const touch = (contract: Hex, slot: Hex, write: boolean) => {
    const key = `${contract}:${slot}`
    const access = accesses.get(key)
    if (access === undefined) accesses.set(key, { contract, slot, write })
    else access.write ||= write
  }

  for (const frame of phase.frames) {
    for (const [opcode, count] of Object.entries(frame.opcodes)) {
      if (count === 0) continue
      if (banned.has(opcode)) report("OP-011", { opcode })
      else if (opcode === "UNDEFINED") report("OP-013", { opcode })
      else if ((opcode === "BALANCE" || opcode === "SELFBALANCE") && !staked) report("OP-080", { opcode })
    }
    if (frame.gasNotBeforeCall) report("OP-012", { opcode: "GAS" })
    if (frame.outcome === "oog" && frame !== root) report("OP-020", { address: frame.to })

    if (frame !== root) checkFrame(frame)
    for (const access of frame.code) checkCode(access)
    for (const slot of frame.reads) touch(frame.context, slot, false)
    for (const slot of frame.writes) touch(frame.context, slot, true)
    // OP-070: transient storage is storage.
    for (const slot of frame.transientReads) touch(frame.context, slot, false)
    for (const slot of frame.transientWrites) touch(frame.context, slot, true)
  }
  for (const access of accesses.values()) checkStorage(access)
  return found

  function checkFrame(frame: Frame) {
    const creator = phase.frames.find((candidate) => candidate.index === frame.parent)?.context ?? frame.from
    // A creation the sender's code makes is the account's, whichever phase runs it.
    const by: Entity = creator === context.sender ? "account" : entity
    if (frame.type === "CREATE2") {
      // OP-031: the factory's one CREATE2 deploys the sender.
      if (deploymentLeft && frame.to === context.sender) deploymentLeft = false
      else if (!mayCreate(creator, "CREATE2")) report("OP-031", { opcode: "CREATE2", address: frame.to }, by)
      return
    }
    if (frame.type === "CREATE") {
      if (!mayCreate(creator, "CREATE")) report("OP-011", { opcode: "CREATE", address: frame.to }, by)
      return
    }
    if (!calls.has(frame.type)) return
    const target = frame.to
    if (target === context.entryPoint) {
      const selector = frame.input.slice(0, 10)
      const argument = frame.input.length === 74 ? `0x${frame.input.slice(34)}` : undefined
      // OP-052 (depositTo(sender)), OP-053 (a plain transfer), OP-055 (incrementNonce), in the account's or factory's
      // phase: bundler-spec-tests accepts them from a contract the sender calls too.
      const senderSide = entity === "account" || entity === "factory"
      const allowed = senderSide &&
        ((selector === depositTo && argument === context.sender) || selector === "0x" || selector === incrementNonce)
      if (!allowed) report("OP-054", { opcode: frame.type, address: target })
    } else if (BigInt(target) <= precompileRange) {
      if (!context.precompiles.has(BigInt(target))) report("OP-062", { address: target })
    } else if (frame.steps === 0 && !(entity === "factory" && target === context.sender)) {
      // OP-041, with OP-042's exception: the factory may touch the sender it deploys.
      report("OP-041", { opcode: frame.type, address: target })
    }
    if (
      (frame.type === "CALL" || frame.type === "CALLCODE") && frame.value !== null &&
      BigInt(frame.value) !== BigInt(0) &&
      target !== context.entryPoint
    ) {
      report("OP-061", { address: target })
    }
    if (delegated.has(target) && target !== context.sender) report("AUTH-030", { address: target })
  }

  function checkCode(access: Frame["code"][number]) {
    if (access.address === context.entryPoint) {
      // OP-051: only `EXTCODESIZE ISZERO`, the check before depositTo.
      if (!(access.opcode === "EXTCODESIZE" && access.next === "ISZERO")) {
        report("OP-054", { opcode: access.opcode, address: access.address })
      }
      return
    }
    const precompile = BigInt(access.address) <= precompileRange && context.precompiles.has(BigInt(access.address))
    if (!access.hasCode && !precompile && !(entity === "factory" && access.address === context.sender)) {
      report("OP-041", { opcode: access.opcode, address: access.address })
    }
    if (delegated.has(access.address) && access.address !== context.sender) {
      report("AUTH-030", { address: access.address })
    }
  }

  function checkStorage({ contract, slot, write }: Access) {
    // The EntryPoint's own storage (deposits, nonces) changes through the calls OP-05x allows.
    if (contract === context.entryPoint || contract === context.sender) return
    const detail: Detail = { address: contract, slot, access: write ? "write" : "read" }
    const own = addressOf(entity, context)
    if (contract === own) {
      if (!staked) report("STO-031", detail)
      return
    }
    // STO-021/022: the sender's associated storage, once it exists or with a staked factory; a staked entity may
    // read it anyway (STO-033).
    if (isAssociated(bases, slot, context.sender)) {
      if (!context.senderExists && !context.staked.factory && !(staked && entity !== "account" && !write)) {
        report("STO-022", detail)
      }
      return
    }
    if (own !== undefined && isAssociated(bases, slot, own)) {
      if (!staked) report("STO-032", detail)
      return
    }
    if (write || !staked) report("STO-033", detail)
  }
}

/**
 * Every rule the trace breaks, in the order the phases ran; duplicates (the same rule, entity and detail) once.
 *
 * @internal
 */
export const evaluate = (trace: ValidationTrace, context: RuleContext): ReadonlyArray<Violation> => {
  const bases = associatedBases(trace.keccak)
  const all = trace.phases.flatMap((phase) => phaseViolations(phase, trace, context, bases))
  if (context.paymaster !== undefined && !context.staked.paymaster && context.paymasterContext !== "0x") {
    all.push(violation("EREP-050", "paymaster"))
  }
  if (context.aggregator !== undefined && !context.staked.aggregator) {
    all.push(violation("EREP-040", "aggregator", { address: context.aggregator }))
  }
  const seen = new Set<string>()
  return all.filter((found) => {
    const key = `${found.rule}:${found.entity}:${JSON.stringify(found.detail)}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * The contracts (not the sender, not the EntryPoint) whose storage associated with the sender or a staked entity the
 * validation used: another op's sender among them breaks STO-041.
 *
 * @internal
 */
export const associatedContracts = (trace: ValidationTrace, context: RuleContext): ReadonlyArray<Hex> => {
  const bases = associatedBases(trace.keccak)
  const owners = [
    context.sender,
    ...(["factory", "paymaster"] as const)
      .filter((entity) => context.staked[entity])
      .map((entity) => addressOf(entity, context))
      .filter((address): address is Hex => address !== undefined)
  ]
  const contracts = new Set<Hex>()
  for (const frame of trace.phases.flatMap((phase) => phase.frames)) {
    if (frame.context === context.sender || frame.context === context.entryPoint) continue
    const slots = [...frame.reads, ...frame.writes, ...frame.transientReads, ...frame.transientWrites]
    if (slots.some((slot) => owners.some((owner) => isAssociated(bases, slot, owner)))) contracts.add(frame.context)
  }
  return [...contracts]
}
