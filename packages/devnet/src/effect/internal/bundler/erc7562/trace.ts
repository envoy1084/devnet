/**
 * A validation trace split into its entities' frames. Every EntryPoint version calls the entities from its own
 * address: `createSender` on the SenderCreator (the factory's phase), `validateUserOp` on the sender and
 * `validatePaymasterUserOp` on the paymaster. Operations queued ahead of the validated one are traced first, so the
 * phases that count are the last operation's.
 *
 * @since 0.0.1
 */
import { type Address, type Hex, toFunctionSelector } from "viem"

import type { RawFrame, RawTrace } from "./rawTrace.ts"

/**
 * A validating entity.
 *
 * @internal
 */
export type Entity = "factory" | "account" | "paymaster" | "aggregator"

/**
 * A frame with its position: index in the trace, call depth (1 for the top-level call) and the address whose storage
 * it uses (the caller's for `DELEGATECALL` and `CALLCODE`).
 *
 * @internal
 */
export interface Frame extends RawFrame {
  readonly index: number
  readonly depth: number
  readonly context: Hex
}

/**
 * One entity's phase: the EntryPoint's call into it, then every frame under that call.
 *
 * @internal
 */
export interface Phase {
  readonly entity: Entity
  readonly frames: ReadonlyArray<Frame>
}

/**
 * A validation trace as the rules see it.
 *
 * @internal
 */
export interface ValidationTrace {
  readonly frames: ReadonlyArray<Frame>
  readonly phases: ReadonlyArray<Phase>
  readonly keccak: ReadonlyArray<Hex>
  readonly delegated: ReadonlyArray<Hex>
  readonly steps: number
  readonly output: Hex
  readonly reverted: boolean
}

const v06Op = "(address,uint256,bytes,bytes,uint256,uint256,uint256,uint256,uint256,bytes,bytes)"
const packedOp = "(address,uint256,bytes,bytes,bytes32,uint256,bytes32,bytes,bytes)"

const entities: ReadonlyMap<string, Entity> = new Map([
  [toFunctionSelector("createSender(bytes)"), "factory"],
  [toFunctionSelector(`validateUserOp(${v06Op},bytes32,uint256)`), "account"],
  [toFunctionSelector(`validateUserOp(${packedOp},bytes32,uint256)`), "account"],
  [toFunctionSelector(`validatePaymasterUserOp(${v06Op},bytes32,uint256)`), "paymaster"],
  [toFunctionSelector(`validatePaymasterUserOp(${packedOp},bytes32,uint256)`), "paymaster"]
])

const positioned = (raw: RawTrace): ReadonlyArray<Frame> => {
  const frames: Array<Frame> = []
  for (const [index, frame] of raw.frames.entries()) {
    const parent = frames[frame.parent]
    const inherits = frame.type === "DELEGATECALL" || frame.type === "CALLCODE"
    frames.push({
      ...frame,
      index,
      depth: parent === undefined ? 1 : parent.depth + 1,
      context: inherits && parent !== undefined ? parent.context : frame.to
    })
  }
  return frames
}

// Frames are in call order, so a frame's descendants follow it without a gap.
const subtree = (frames: ReadonlyArray<Frame>, root: Frame): ReadonlyArray<Frame> => {
  const inside = new Set([root.index])
  const result = [root]
  for (let index = root.index + 1; index < frames.length && inside.has(frames[index]!.parent); index++) {
    inside.add(index)
    result.push(frames[index]!)
  }
  return result
}

/**
 * A trace of one entity's own call (the aggregator's `validateUserOpSignature`): one phase of every frame.
 *
 * @internal
 */
export const singlePhase = (raw: RawTrace, entity: Entity): ValidationTrace => {
  const frames = positioned(raw)
  return {
    frames,
    phases: [{ entity, frames }],
    keccak: raw.keccak,
    delegated: raw.delegated,
    steps: raw.steps,
    output: raw.output,
    reverted: raw.reverted
  }
}

/**
 * Splits `raw` into the phases of the last operation it validated.
 *
 * @internal
 */
export const validationTrace = (raw: RawTrace, entryPoint: Address): ValidationTrace => {
  const frames = positioned(raw)
  const caller = entryPoint.toLowerCase()
  // Group the EntryPoint's entity calls by operation: a factory starts one, an account starts one unless it follows
  // its own operation's factory, and a paymaster joins the current one.
  const operations: Array<Array<{ readonly entity: Entity; readonly frame: Frame }>> = []
  for (const frame of frames) {
    const entity = frame.from === caller ? entities.get(frame.input.slice(0, 10)) : undefined
    if (entity === undefined) continue
    const current = operations[operations.length - 1]
    const joins = current !== undefined &&
      (entity === "paymaster" || (entity === "account" && current.length === 1 && current[0]!.entity === "factory"))
    if (joins) current.push({ entity, frame })
    else operations.push([{ entity, frame }])
  }
  const last = operations[operations.length - 1] ?? []
  return {
    frames,
    phases: last.map(({ entity, frame }) => ({ entity, frames: subtree(frames, frame) })),
    keccak: raw.keccak,
    delegated: raw.delegated,
    steps: raw.steps,
    output: raw.output,
    reverted: raw.reverted
  }
}

// Precompiles have no code to change.
const precompileRange = BigInt(0xffff)

/**
 * Every address a phase visited (called, delegated to, ran in, or read the code of), with the first phase that did:
 * the code COD-010 holds still until the bundle.
 *
 * @internal
 */
export const visitedAddresses = (
  trace: ValidationTrace
): ReadonlyArray<{ readonly entity: Entity; readonly address: Hex }> => {
  const visited: Array<{ readonly entity: Entity; readonly address: Hex }> = []
  const seen = new Set<string>()
  for (const phase of trace.phases) {
    for (const frame of phase.frames) {
      for (const address of [frame.to, frame.context, ...frame.code.map((access) => access.address)]) {
        if (address.length !== 42 || BigInt(address) <= precompileRange || seen.has(address)) continue
        seen.add(address)
        visited.push({ entity: phase.entity, address })
      }
    }
  }
  return visited
}
