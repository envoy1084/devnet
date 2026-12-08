/**
 * The dev bundler's own state: queued operations, the outcome of each operation it saw, the bundling mode and ERC-7562
 * reputation. It is one immutable value, so the isolation participant snapshots it by reference.
 *
 * @since 0.0.1
 */
import type { Hex } from "viem"

import type { Aggregation } from "./aggregation.ts"
import { nonceOf, type Operation } from "./codec.ts"
import type { EntryPoint } from "./entryPoints.ts"
import type { Reputation } from "./erc7562/reputation.ts"
import { type BundlerRpcError, invalidParams } from "./errors.ts"

/**
 * When the bundler bundles: at once for each op (`immediate`), as ops arrive (`auto`), or on `flush` (`manual`).
 *
 * @internal
 */
export type Bundling = "immediate" | "auto" | "manual"

/**
 * What full validation recorded about a queued op: its entities' stakes, the contracts whose storage associated with
 * its sender or a staked entity it used (STO-041), the block it arrived in (throttled entities' residency), and what
 * the second validation compares (code hashes, context size).
 *
 * @internal
 */
export interface Admitted {
  readonly staked: {
    readonly account: boolean
    readonly factory: boolean
    readonly paymaster: boolean
    readonly aggregator: boolean
  }
  readonly associated: ReadonlyArray<Hex>
  readonly block: bigint
  /** The code hash of every visited address at admission, and the phase that visited it (COD-010). */
  readonly codeHashes: ReadonlyArray<{
    readonly entity: "account" | "factory" | "paymaster" | "aggregator"
    readonly address: Hex
    readonly hash: Hex
  }>
  /** The paymaster's context size at admission (EREP-055). */
  readonly contextSize: number
}

/**
 * A queued operation.
 *
 * @internal
 */
export interface Entry {
  readonly op: Operation
  readonly entryPoint: EntryPoint
  readonly hash: Hex
  readonly validAfter: bigint
  readonly validUntil: bigint
  readonly arrival: number
  /** Set when the op passed full validation. */
  readonly admitted?: Admitted | undefined
  /** Set when its account names an aggregator. */
  readonly aggregation?: Aggregation | undefined
}

/**
 * What became of an operation the bundler saw. Inclusion is never stored: it is read from the chain's logs.
 *
 * @internal
 */
export type Status =
  | { readonly _tag: "queued" }
  | { readonly _tag: "rejected"; readonly reason: string }
  | { readonly _tag: "submitted"; readonly transactionHash: Hex }

/** @internal */
export interface State {
  readonly entries: ReadonlyArray<Entry>
  readonly status: ReadonlyMap<Hex, Status>
  readonly bundling: Bundling
  readonly arrivals: number
  readonly reputation: Reputation
}

/** @internal */
export const empty = (bundling: Bundling): State => ({
  entries: [],
  status: new Map(),
  bundling,
  arrivals: 0,
  reputation: new Map()
})

/** @internal */
export const withStatus = (state: State, updates: ReadonlyArray<readonly [Hex, Status]>): State => {
  const status = new Map(state.status)
  for (const [hash, value] of updates) status.set(hash, value)
  return { ...state, status }
}

const sameSender = (a: Entry, entryPoint: EntryPoint, op: Operation) =>
  a.entryPoint.address === entryPoint.address && a.op.sender.toLowerCase() === op.sender.toLowerCase()

/**
 * The queued ops of a sender's nonce key, by sequence.
 *
 * @internal
 */
export const queuedFor = (state: State, entryPoint: EntryPoint, op: Operation): ReadonlyArray<Entry> => {
  const { key } = nonceOf(op)
  return state.entries
    .filter((entry) => sameSender(entry, entryPoint, op) && nonceOf(entry.op).key === key)
    .sort((a, b) => (nonceOf(a.op).sequence < nonceOf(b.op).sequence ? -1 : 1))
}

/**
 * The queued op `op` would replace (same EntryPoint, sender and nonce), if any.
 *
 * @internal
 */
export const replacedBy = (state: State, entryPoint: EntryPoint, op: Operation): Entry | undefined =>
  state.entries.find((entry) => sameSender(entry, entryPoint, op) && entry.op.nonce === op.nonce)

/**
 * Queues `entry`: a replacement must raise both fees by `bumpPercent`; a sender has at most `maxPerSender` ops queued.
 *
 * @internal
 */
export const add = (
  state: State,
  entry: Omit<Entry, "arrival">,
  limits: { readonly maxPerSender: number; readonly bumpPercent: number }
): State | BundlerRpcError => {
  const replaced = replacedBy(state, entry.entryPoint, entry.op)
  if (replaced !== undefined) {
    const bumped = (old: bigint, next: bigint) => next * BigInt(100) >= old * BigInt(100 + limits.bumpPercent)
    if (
      !bumped(replaced.op.maxFeePerGas, entry.op.maxFeePerGas) ||
      !bumped(replaced.op.maxPriorityFeePerGas, entry.op.maxPriorityFeePerGas)
    ) {
      return invalidParams(
        `replacement underpriced: raise maxFeePerGas and maxPriorityFeePerGas by ${limits.bumpPercent}%`
      )
    }
  }
  const others = state.entries.filter((candidate) => candidate !== replaced)
  if (
    replaced === undefined &&
    others.filter((candidate) => sameSender(candidate, entry.entryPoint, entry.op)).length >= limits.maxPerSender
  ) {
    return invalidParams(`sender ${entry.op.sender} already has ${limits.maxPerSender} user operations queued`)
  }
  const status = new Map(state.status)
  if (replaced !== undefined) status.set(replaced.hash, { _tag: "rejected", reason: "replaced" })
  status.set(entry.hash, { _tag: "queued" })
  return {
    ...state,
    entries: [...others, { ...entry, arrival: state.arrivals }],
    status,
    arrivals: state.arrivals + 1
  }
}

/**
 * Removes ops from the mempool, recording their new status.
 *
 * @internal
 */
export const remove = (state: State, updates: ReadonlyArray<readonly [Hex, Status]>): State => {
  const hashes = new Set(updates.map(([hash]) => hash))
  return withStatus({ ...state, entries: state.entries.filter((entry) => !hashes.has(entry.hash)) }, updates)
}

/**
 * The next bundle of an EntryPoint at chain time `now`: eligible ops in arrival order, at most one per sender and
 * nonce key, at most `maxSize`; and the ops whose `validUntil` has passed.
 *
 * @internal
 */
export const nextBundle = (
  state: State,
  entryPoint: EntryPoint,
  now: bigint,
  maxSize: number
): { readonly bundle: ReadonlyArray<Entry>; readonly expired: ReadonlyArray<Entry> } => {
  const bundle: Array<Entry> = []
  const expired: Array<Entry> = []
  const taken = new Set<string>()
  const ordered = state.entries
    .filter((entry) => entry.entryPoint.address === entryPoint.address)
    .sort((a, b) => a.arrival - b.arrival)
  for (const entry of ordered) {
    if (entry.validUntil !== BigInt(0) && entry.validUntil <= now) {
      expired.push(entry)
      continue
    }
    if (entry.validAfter > now || bundle.length >= maxSize) continue
    const { key, sequence } = nonceOf(entry.op)
    const slot = `${entry.op.sender.toLowerCase()}:${key}`
    // Only the lowest queued sequence of a key can go now; the next waits for the next bundle.
    const lower = ordered.some((other) =>
      other !== entry && other.op.sender.toLowerCase() === entry.op.sender.toLowerCase() &&
      nonceOf(other.op).key === key && nonceOf(other.op).sequence < sequence
    )
    if (taken.has(slot) || lower) continue
    taken.add(slot)
    bundle.push(entry)
  }
  return { bundle, expired }
}
