/**
 * Full validation's part in the bundler's life: admitting an operation (the mempool rules and `opsSeen`), its
 * inclusion (`opsIncluded`), the bundle's second validation, throttled entities and penalties, and the debug RPCs
 * that read and set reputation, stakes and the staking thresholds.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Ref from "effect/Ref"
import { type Address, type Client, decodeFunctionResult, encodeFunctionData, type Hex, toHex } from "viem"

import { type Operation, paymasterOf } from "../codec.ts"
import type { EntryPoint } from "../entryPoints.ts"
import { type BundlerRpcError, invalidParams } from "../errors.ts"
import { type Admitted, type Entry, remove, type State } from "../mempool.ts"
import { request } from "../node.ts"
import { delegationOverride, pendingBlock } from "../validation.ts"
import type { Checked, Compliance } from "./check.ts"
import { admissionError, entitiesOf } from "./mempoolRules.ts"
import { countersOf, dump, type Limits, replace, statusOf, update } from "./reputation.ts"
import { blamed, codeHashesOf, type Dropped, revalidate } from "./revalidation.ts"

/**
 * What the engine calls in full mode.
 *
 * @internal
 */
export interface ComplianceHooks {
  /** The current settings (`debug_bundler_setConfiguration` changes the staking thresholds). */
  readonly settings: Effect.Effect<Compliance>
  /** Checks the mempool rules for a validated op; what to record with it. */
  readonly admit: (
    entryPoint: EntryPoint,
    op: Operation,
    checked: Checked,
    replaced: Entry | undefined
  ) => Effect.Effect<Admitted, BundlerRpcError>
  /**
   * Counts an admitted op as seen (its factory and paymaster, and its sender when staked); a replacement counts only
   * the entities it brings and takes one back from those it drops (GREP-050).
   */
  readonly seen: (
    entryPoint: EntryPoint,
    op: Operation,
    admitted: Admitted,
    replaced: Entry | undefined
  ) => Effect.Effect<void, BundlerRpcError>
  /** Counts ops a successful bundle included. */
  readonly included: (
    entryPoint: EntryPoint,
    entries: ReadonlyArray<Pick<Entry, "op" | "admitted">>
  ) => Effect.Effect<void, BundlerRpcError>
  /**
   * Drops ops of entities banned since admission (GREP-010) and throttled entities' ops past their live blocks, keeps
   * at most `throttledEntityBundleCount` ops per throttled entity, and keeps an op that uses associated storage in
   * another bundled op's sender for a later bundle (STO-041).
   */
  readonly throttle: (
    entryPoint: EntryPoint,
    bundle: ReadonlyArray<Entry>
  ) => Effect.Effect<ReadonlyArray<Entry>, BundlerRpcError>
  /** The second validation of each admitted op: what fails leaves the mempool, and its entity is penalised. */
  readonly revalidate: (
    entryPoint: EntryPoint,
    bundle: ReadonlyArray<Entry>
  ) => Effect.Effect<ReadonlyArray<Entry>, BundlerRpcError>
  /** An op that failed the bundle after passing its second validation: its entity is banned (GREP-040). */
  readonly crashed: (entryPoint: EntryPoint, entry: Entry, reason: string) => Effect.Effect<void, BundlerRpcError>
  readonly handlers: Readonly<
    Record<string, (params: ReadonlyArray<unknown>) => Effect.Effect<unknown, BundlerRpcError>>
  >
}

const quantity = (value: unknown, name: string): Effect.Effect<bigint, BundlerRpcError> => {
  try {
    if (typeof value === "number" || typeof value === "bigint") return Effect.succeed(BigInt(value))
    if (typeof value === "string" && value !== "") return Effect.succeed(BigInt(value))
  } catch {
    return Effect.fail(invalidParams(`${name} is not a quantity`))
  }
  return Effect.fail(invalidParams(`${name} is not a quantity`))
}

/**
 * The hooks, over the bundler's state.
 *
 * @internal
 */
export const makeCompliance = Effect.fnUntraced(function*(input: {
  readonly client: Client
  readonly state: Ref.Ref<State>
  readonly compliance: Compliance
  readonly limits: Limits
  readonly tracking: boolean
  readonly entryPointOf: (address: unknown) => Effect.Effect<EntryPoint, BundlerRpcError>
}) {
  const { client, limits, state } = input
  const settings = yield* Ref.make(input.compliance)
  const chainTime = Effect.map(pendingBlock(client), (block) => block.timestamp)

  // The entities reputation counts for an op: its factory and paymaster, and its sender only when staked.
  const counted = (op: Operation, admitted: Admitted | undefined) =>
    entitiesOf(op)
      .filter((entity) => entity.role !== "account" || admitted?.staked.account === true)
      .map((entity) => entity.address)

  const depositOf = (entryPoint: EntryPoint, address: Hex) =>
    Effect.map(
      request<Hex>(client, "eth_call", [
        {
          to: entryPoint.address,
          data: encodeFunctionData({ abi: entryPoint.abi, functionName: "balanceOf", args: [address] } as never)
        },
        "latest"
      ]),
      BigInt
    )

  const admit = Effect.fnUntraced(function*(
    entryPoint: EntryPoint,
    op: Operation,
    checked: Checked,
    replaced: Entry | undefined
  ) {
    const block = yield* pendingBlock(client)
    const paymaster = paymasterOf(op)
    const hashes = yield* codeHashesOf(client, checked.visited.map((visit) => visit.address), delegationOverride(op))
    const admitted: Admitted = {
      staked: checked.staked,
      associated: checked.associated,
      block: block.number,
      codeHashes: checked.visited.map((visit, index) => ({ ...visit, hash: hashes[index]! })),
      contextSize: (checked.result.paymasterContext.length - 2) / 2
    }
    const current = yield* Ref.get(state)
    const error = admissionError({
      entries: current.entries.filter((entry) => entry !== replaced),
      entryPoint,
      op,
      admitted,
      reputation: current.reputation,
      limits,
      now: block.timestamp,
      deposit: paymaster === undefined ? undefined : yield* depositOf(entryPoint, paymaster)
    })
    if (error !== undefined) return yield* error
    return admitted
  })

  const seen = Effect.fnUntraced(function*(
    entryPoint: EntryPoint,
    op: Operation,
    admitted: Admitted,
    replaced: Entry | undefined
  ) {
    if (!input.tracking) return
    const now = yield* chainTime
    // A replacement counts only the entities it brings, and takes back those it drops (GREP-050).
    const before = new Set(replaced === undefined ? [] : counted(replaced.op, replaced.admitted))
    const after = new Set(counted(op, admitted))
    const added = [...after].filter((address) => !before.has(address))
    const dropped = [...before].filter((address) => !after.has(address))
    yield* Ref.update(state, (current) => {
      const counted = update(current.reputation, entryPoint.address, added, now, (counters) => ({
        ...counters,
        opsSeen: counters.opsSeen + 1
      }))
      return {
        ...current,
        reputation: update(counted, entryPoint.address, dropped, now, (counters) => ({
          ...counters,
          opsSeen: counters.opsSeen - 1
        }))
      }
    })
  })

  const included = Effect.fnUntraced(function*(
    entryPoint: EntryPoint,
    entries: ReadonlyArray<Pick<Entry, "op" | "admitted">>
  ) {
    if (!input.tracking || entries.length === 0) return
    const now = yield* chainTime
    yield* Ref.update(state, (current) => ({
      ...current,
      reputation: entries.reduce(
        (reputation, entry) =>
          update(reputation, entryPoint.address, counted(entry.op, entry.admitted), now, (counters) => ({
            ...counters,
            opsIncluded: counters.opsIncluded + 1
          })),
        current.reputation
      )
    }))
  })

  const throttle = Effect.fnUntraced(function*(entryPoint: EntryPoint, bundle: ReadonlyArray<Entry>) {
    const block = yield* pendingBlock(client)
    const { reputation } = yield* Ref.get(state)
    const status = (address: Hex) =>
      statusOf(countersOf(reputation, entryPoint.address, address, block.timestamp), limits)
    const throttled = (address: Hex) => status(address) === "throttled"
    const perEntity = new Map<Hex, number>()
    const kept: Array<Entry> = []
    const stale: Array<Entry> = []
    const banned: Array<Entry> = []
    for (const entry of bundle) {
      // GREP-010: ops of an entity banned since their admission leave the mempool.
      if (
        entitiesOf(entry.op).some((entity) =>
          (entity.role !== "account" || entry.admitted?.staked.account === true) && status(entity.address) === "banned"
        )
      ) {
        banned.push(entry)
        continue
      }
      // STO-041: an op that uses associated storage in another bundled op's sender (or whose sender another bundled
      // op's storage use reaches) waits for a later bundle.
      const sender = entry.op.sender.toLowerCase() as Hex
      const touches = (other: Entry) =>
        (entry.admitted?.associated ?? []).includes(other.op.sender.toLowerCase() as Hex) ||
        (other.admitted?.associated ?? []).includes(sender)
      if (kept.some((other) => other.op.sender.toLowerCase() !== sender && touches(other))) continue
      const limited = entitiesOf(entry.op).map((entity) => entity.address).filter(throttled)
      if (limited.length === 0) {
        kept.push(entry)
        continue
      }
      // GREP-020: a throttled entity's ops live THROTTLED_ENTITY_LIVE_BLOCKS blocks, and fill at most
      // THROTTLED_ENTITY_BUNDLE_COUNT places in a bundle.
      const arrived = entry.admitted?.block ?? block.number
      if (block.number - arrived > BigInt(limits.throttledEntityLiveBlocks)) {
        stale.push(entry)
        continue
      }
      if (limited.some((address) => (perEntity.get(address) ?? 0) >= limits.throttledEntityBundleCount)) continue
      for (const address of limited) perEntity.set(address, (perEntity.get(address) ?? 0) + 1)
      kept.push(entry)
    }
    if (stale.length > 0 || banned.length > 0) {
      yield* Ref.update(state, (current) =>
        remove(current, [
          ...stale.map((entry) => [entry.hash, { _tag: "rejected", reason: "throttled entity (GREP-020)" }] as const),
          ...banned.map((entry) => [entry.hash, { _tag: "rejected", reason: "banned entity (GREP-010)" }] as const)
        ]))
    }
    return kept
  })

  // EREP-015: a paymaster is not counted for its factory's or account's failure. A staked entity (or a paymaster) that
  // broke a rule, an entity that failed the bundle (GREP-040) and a paymaster whose context changed size (EREP-055)
  // are banned.
  const penalise = Effect.fnUntraced(function*(
    entryPoint: EntryPoint,
    entry: Entry,
    failure: Pick<Dropped, "blamed"> & { readonly kind: Dropped["kind"] | "crash" }
  ) {
    if (!input.tracking || entry.admitted === undefined) return
    const now = yield* chainTime
    const { staked } = entry.admitted
    const entities = entitiesOf(entry.op)
    const addressOf = (role: string) => entities.find((entity) => entity.role === role)?.address
    const paymaster = addressOf("paymaster")
    const culprit = failure.blamed === undefined ? undefined : addressOf(failure.blamed)
    const ban = culprit !== undefined && failure.blamed !== undefined &&
      (failure.kind === "crash" || failure.kind === "context" ||
        (failure.kind === "rule" && (staked[failure.blamed] || failure.blamed === "paymaster")))
    yield* Ref.update(state, (current) => {
      let reputation = current.reputation
      // EREP-015, and EREP-030: a staked account answers for its paymaster's failure.
      const accountable = failure.blamed === "account" || failure.blamed === "factory" ||
        (failure.blamed === "paymaster" && staked.account)
      if (failure.kind !== "crash" && paymaster !== undefined && accountable) {
        reputation = update(reputation, entryPoint.address, [paymaster], now, (counters) => ({
          ...counters,
          opsSeen: counters.opsSeen - 1
        }))
      }
      if (ban) {
        reputation = update(reputation, entryPoint.address, [culprit], now, () => ({
          opsSeen: limits.banOpsSeenPenalty,
          opsIncluded: 0
        }))
      }
      return { ...current, reputation }
    })
  })

  const revalidateBundle = Effect.fnUntraced(function*(entryPoint: EntryPoint, bundle: ReadonlyArray<Entry>) {
    const current = yield* Ref.get(settings)
    const kept: Array<Entry> = []
    for (const entry of bundle) {
      if (entry.admitted === undefined) {
        kept.push(entry)
        continue
      }
      const dropped = yield* revalidate(
        client,
        entryPoint,
        entry.op,
        entry.admitted,
        current,
        delegationOverride(entry.op)
      )
      if (dropped === undefined) {
        kept.push(entry)
        continue
      }
      yield* Ref.update(state, (now) => remove(now, [[entry.hash, { _tag: "rejected", reason: dropped.reason }]]))
      yield* penalise(entryPoint, entry, dropped)
    }
    return kept
  })

  const crashed = (entryPoint: EntryPoint, entry: Entry, reason: string) =>
    entry.admitted === undefined
      ? Effect.void
      : penalise(entryPoint, entry, { kind: "crash", blamed: blamed(entry.op, entry.admitted.staked, reason) })

  const handlers: ComplianceHooks["handlers"] = {
    debug_bundler_dumpReputation: Effect.fnUntraced(function*(params: ReadonlyArray<unknown>) {
      const entryPoint = yield* input.entryPointOf(params[0])
      const now = yield* chainTime
      return dump((yield* Ref.get(state)).reputation, entryPoint.address, now, limits).map((entry) => ({
        address: entry.address,
        opsSeen: toHex(entry.opsSeen),
        opsIncluded: toHex(entry.opsIncluded),
        // As eth-infinitism's bundler answers: 0 ok, 1 throttled, 2 banned.
        status: toHex(["ok", "throttled", "banned"].indexOf(entry.status))
      }))
    }),
    debug_bundler_setReputation: Effect.fnUntraced(function*(params: ReadonlyArray<unknown>) {
      const entryPoint = yield* input.entryPointOf(params[1])
      if (!Array.isArray(params[0])) return yield* invalidParams("reputation entries must be an array")
      const entries = yield* Effect.forEach(
        params[0] as ReadonlyArray<
          { readonly address?: unknown; readonly opsSeen?: unknown; readonly opsIncluded?: unknown }
        >,
        Effect.fnUntraced(function*(entry) {
          if (typeof entry.address !== "string") return yield* invalidParams("a reputation entry has no address")
          return {
            address: entry.address as Hex,
            opsSeen: Number(yield* quantity(entry.opsSeen, "opsSeen")),
            opsIncluded: Number(yield* quantity(entry.opsIncluded, "opsIncluded"))
          }
        })
      )
      const now = yield* chainTime
      yield* Ref.update(state, (current) => ({
        ...current,
        reputation: replace(current.reputation, entryPoint.address, entries, now)
      }))
      return "ok"
    }),
    debug_bundler_clearReputation: () =>
      Effect.as(Ref.update(state, (current) => ({ ...current, reputation: new Map() })), "ok"),
    debug_bundler_getStakeStatus: Effect.fnUntraced(function*(params: ReadonlyArray<unknown>) {
      const entryPoint = yield* input.entryPointOf(params[1])
      if (typeof params[0] !== "string") return yield* invalidParams("address is required")
      const address = params[0] as Address
      const data = yield* request<Hex>(client, "eth_call", [
        {
          to: entryPoint.address,
          data: encodeFunctionData({ abi: entryPoint.abi, functionName: "getDepositInfo", args: [address] } as never)
        },
        "latest"
      ])
      const info = decodeFunctionResult({
        abi: entryPoint.abi,
        functionName: "getDepositInfo",
        data
      } as never) as unknown as { readonly stake: bigint; readonly unstakeDelaySec: number | bigint }
      const current = yield* Ref.get(settings)
      const unstakeDelaySec = BigInt(info.unstakeDelaySec)
      return {
        stakeInfo: { addr: address, stake: info.stake.toString(), unstakeDelaySec: unstakeDelaySec.toString() },
        isStaked: info.stake >= current.minStake && unstakeDelaySec >= current.minUnstakeDelay
      }
    }),
    debug_bundler_setConfiguration: Effect.fnUntraced(function*(params: ReadonlyArray<unknown>) {
      const changes = (params[0] ?? {}) as Readonly<Record<string, unknown>>
      const known = ["minStake", "minUnstakeDelay", "expectedBundleSize"]
      const unknown = Object.keys(changes).filter((key) => !known.includes(key))
      if (unknown.length > 0) return yield* invalidParams(`unsupported configuration: ${unknown.join(", ")}`)
      const current = yield* Ref.get(settings)
      yield* Ref.set(settings, {
        ...current,
        ...(changes["minStake"] === undefined ? {} : { minStake: yield* quantity(changes["minStake"], "minStake") }),
        ...(changes["minUnstakeDelay"] === undefined
          ? {}
          : { minUnstakeDelay: yield* quantity(changes["minUnstakeDelay"], "minUnstakeDelay") }),
        ...(changes["expectedBundleSize"] === undefined
          ? {}
          : { expectedBundleSize: Number(yield* quantity(changes["expectedBundleSize"], "expectedBundleSize")) })
      })
      return "ok"
    })
  }

  return {
    settings: Ref.get(settings),
    admit,
    seen,
    included,
    throttle,
    revalidate: revalidateBundle,
    crashed,
    handlers
  } satisfies ComplianceHooks
})
