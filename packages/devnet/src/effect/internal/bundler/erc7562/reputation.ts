/**
 * ERC-7562 reputation on chain time: per EntryPoint and entity, `opsSeen` and `opsIncluded`, decayed by 23/24 every
 * hour of chain time (applied lazily, when an entry is next read), and the status they give. One immutable map, part
 * of the bundler's state, so a revert restores it with the chain.
 *
 * @since 0.0.1
 */
import type { Hex } from "viem"

import type { ReputationLimits } from "../../../DevBundler.ts"

/**
 * ERC-7562's reputation and mempool constants.
 *
 * @internal
 */
export type Limits = ReputationLimits

/**
 * The ERC's values.
 *
 * @internal
 */
export const defaultLimits: Limits = {
  sameSenderMempoolCount: 4,
  sameUnstakedEntityMempoolCount: 10,
  throttledEntityMempoolCount: 4,
  throttledEntityLiveBlocks: 10,
  throttledEntityBundleCount: 4,
  minInclusionRateDenominator: 10,
  throttlingSlack: 10,
  banSlack: 50,
  banOpsSeenPenalty: 10_000,
  maxOpsAllowedUnstakedEntity: 10_000
}

/**
 * An entity's standing.
 *
 * @internal
 */
export type Status = "ok" | "throttled" | "banned"

interface Counters {
  readonly opsSeen: number
  readonly opsIncluded: number
  /** The chain time the counters were last decayed to; it moves in whole hours. */
  readonly decayedAt: bigint
}

/**
 * Every entity's counters, by `entryPoint:address` (lowercase).
 *
 * @internal
 */
export type Reputation = ReadonlyMap<string, Counters>

const hour = BigInt(3600)
const keyOf = (entryPoint: Hex, address: Hex) => `${entryPoint.toLowerCase()}:${address.toLowerCase()}`

// Each whole hour multiplies both counters by 23/24 (integer); zeros stay zero, so the loop stops early.
const decayed = (counters: Counters, now: bigint): Counters => {
  if (now <= counters.decayedAt) return counters
  const hours = (now - counters.decayedAt) / hour
  let { opsIncluded, opsSeen } = counters
  for (let step = BigInt(0); step < hours && (opsSeen > 0 || opsIncluded > 0); step++) {
    opsSeen = Math.floor((opsSeen * 23) / 24)
    opsIncluded = Math.floor((opsIncluded * 23) / 24)
  }
  return { opsSeen, opsIncluded, decayedAt: counters.decayedAt + hours * hour }
}

/**
 * An entity's counters at chain time `now`.
 *
 * @internal
 */
export const countersOf = (
  reputation: Reputation,
  entryPoint: Hex,
  address: Hex,
  now: bigint
): { readonly opsSeen: number; readonly opsIncluded: number } => {
  const counters = reputation.get(keyOf(entryPoint, address))
  if (counters === undefined) return { opsSeen: 0, opsIncluded: 0 }
  const { opsIncluded, opsSeen } = decayed(counters, now)
  return { opsSeen, opsIncluded }
}

/**
 * The status counters give: banned past `banSlack`, throttled past `throttlingSlack`.
 *
 * @internal
 */
export const statusOf = (
  counters: { readonly opsSeen: number; readonly opsIncluded: number },
  limits: Limits
): Status => {
  const maxSeen = Math.floor(counters.opsSeen / limits.minInclusionRateDenominator)
  if (maxSeen > counters.opsIncluded + limits.banSlack) return "banned"
  if (maxSeen > counters.opsIncluded + limits.throttlingSlack) return "throttled"
  return "ok"
}

/**
 * Applies `change` to the counters of each address, decayed to `now` first.
 *
 * @internal
 */
export const update = (
  reputation: Reputation,
  entryPoint: Hex,
  addresses: ReadonlyArray<Hex>,
  now: bigint,
  change: (counters: { readonly opsSeen: number; readonly opsIncluded: number }) => {
    readonly opsSeen: number
    readonly opsIncluded: number
  }
): Reputation => {
  const next = new Map(reputation)
  for (const address of new Set(addresses.map((each) => each.toLowerCase() as Hex))) {
    const key = keyOf(entryPoint, address)
    const current = next.get(key)
    const base = current === undefined ? { opsSeen: 0, opsIncluded: 0, decayedAt: now } : decayed(current, now)
    const changed = change(base)
    next.set(key, {
      opsSeen: Math.max(0, changed.opsSeen),
      opsIncluded: Math.max(0, changed.opsIncluded),
      decayedAt: base.decayedAt
    })
  }
  return next
}

/**
 * One entity's reputation as `debug_bundler_dumpReputation` lists it.
 *
 * @internal
 */
export interface DumpedEntry {
  readonly address: Hex
  readonly opsSeen: number
  readonly opsIncluded: number
  readonly status: Status
}

/**
 * The entities of an EntryPoint, at chain time `now`.
 *
 * @internal
 */
export const dump = (
  reputation: Reputation,
  entryPoint: Hex,
  now: bigint,
  limits: Limits
): ReadonlyArray<DumpedEntry> => {
  const prefix = `${entryPoint.toLowerCase()}:`
  return [...reputation.entries()]
    .filter(([key]) => key.startsWith(prefix))
    .map(([key, counters]) => {
      const current = decayed(counters, now)
      return {
        address: key.slice(prefix.length) as Hex,
        opsSeen: current.opsSeen,
        opsIncluded: current.opsIncluded,
        status: statusOf(current, limits)
      }
    })
}

/**
 * Replaces entities' counters (`debug_bundler_setReputation`), as of `now`.
 *
 * @internal
 */
export const replace = (
  reputation: Reputation,
  entryPoint: Hex,
  entries: ReadonlyArray<{ readonly address: Hex; readonly opsSeen: number; readonly opsIncluded: number }>,
  now: bigint
): Reputation => {
  const next = new Map(reputation)
  for (const entry of entries) {
    next.set(keyOf(entryPoint, entry.address), {
      opsSeen: entry.opsSeen,
      opsIncluded: entry.opsIncluded,
      decayedAt: now
    })
  }
  return next
}
