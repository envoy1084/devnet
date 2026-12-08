/**
 * Full validation's part in the bundler's life: admitting an operation (the mempool rules and `opsSeen`), its
 * inclusion (`opsIncluded`), throttled entities at bundle time (GREP-020), and the debug RPCs that read and set
 * reputation, stakes and the staking thresholds.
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
import { pendingBlock } from "../validation.ts"
import type { Checked, Compliance } from "./check.ts"
import { admissionError, entitiesOf } from "./mempoolRules.ts"
import { countersOf, dump, type Limits, replace, statusOf, update } from "./reputation.ts"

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
  /** Counts an admitted op as seen; a replacement that dropped an entity takes one back (GREP-050). */
  readonly seen: (
    entryPoint: EntryPoint,
    op: Operation,
    replaced: Entry | undefined
  ) => Effect.Effect<void, BundlerRpcError>
  /** Counts ops a successful bundle included. */
  readonly included: (entryPoint: EntryPoint, ops: ReadonlyArray<Operation>) => Effect.Effect<void, BundlerRpcError>
  /** Keeps at most `throttledEntityBundleCount` ops per throttled entity, and drops those past their live blocks. */
  readonly throttle: (
    entryPoint: EntryPoint,
    bundle: ReadonlyArray<Entry>
  ) => Effect.Effect<ReadonlyArray<Entry>, BundlerRpcError>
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
    const admitted: Admitted = { staked: checked.staked, associated: checked.associated, block: block.number }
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

  const seen = Effect.fnUntraced(function*(entryPoint: EntryPoint, op: Operation, replaced: Entry | undefined) {
    if (!input.tracking) return
    const now = yield* chainTime
    const kept = new Set(entitiesOf(op).map((entity) => entity.address))
    const dropped = replaced === undefined
      ? []
      : entitiesOf(replaced.op).map((entity) => entity.address).filter((address) => !kept.has(address))
    yield* Ref.update(state, (current) => {
      const counted = update(current.reputation, entryPoint.address, [...kept], now, (counters) => ({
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

  const included = Effect.fnUntraced(function*(entryPoint: EntryPoint, ops: ReadonlyArray<Operation>) {
    if (!input.tracking || ops.length === 0) return
    const now = yield* chainTime
    yield* Ref.update(state, (current) => ({
      ...current,
      reputation: ops.reduce(
        (reputation, op) =>
          update(reputation, entryPoint.address, entitiesOf(op).map((entity) => entity.address), now, (counters) => ({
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
    const throttled = (address: Hex) =>
      statusOf(countersOf(reputation, entryPoint.address, address, block.timestamp), limits) === "throttled"
    const perEntity = new Map<Hex, number>()
    const kept: Array<Entry> = []
    const stale: Array<Entry> = []
    for (const entry of bundle) {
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
    if (stale.length > 0) {
      yield* Ref.update(state, (current) =>
        remove(
          current,
          stale.map((entry) => [entry.hash, { _tag: "rejected", reason: "throttled entity (GREP-020)" }] as const)
        ))
    }
    return kept
  })

  const handlers: ComplianceHooks["handlers"] = {
    debug_bundler_dumpReputation: Effect.fnUntraced(function*(params: ReadonlyArray<unknown>) {
      const entryPoint = yield* input.entryPointOf(params[0])
      const now = yield* chainTime
      return dump((yield* Ref.get(state)).reputation, entryPoint.address, now, limits).map((entry) => ({
        address: entry.address,
        opsSeen: toHex(entry.opsSeen),
        opsIncluded: toHex(entry.opsIncluded),
        status: entry.status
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
        stakeInfo: { addr: address, stake: toHex(info.stake), unstakeDelaySec: toHex(unstakeDelaySec) },
        isStaked: info.stake >= current.minStake && unstakeDelaySec >= current.minUnstakeDelay
      }
    }),
    debug_bundler_setConfiguration: Effect.fnUntraced(function*(params: ReadonlyArray<unknown>) {
      const changes = (params[0] ?? {}) as Readonly<Record<string, unknown>>
      const unknown = Object.keys(changes).filter((key) => key !== "minStake" && key !== "minUnstakeDelay")
      if (unknown.length > 0) return yield* invalidParams(`unsupported configuration: ${unknown.join(", ")}`)
      const current = yield* Ref.get(settings)
      yield* Ref.set(settings, {
        ...current,
        ...(changes["minStake"] === undefined ? {} : { minStake: yield* quantity(changes["minStake"], "minStake") }),
        ...(changes["minUnstakeDelay"] === undefined
          ? {}
          : { minUnstakeDelay: yield* quantity(changes["minUnstakeDelay"], "minUnstakeDelay") })
      })
      return "ok"
    })
  }

  return { settings: Ref.get(settings), admit, seen, included, throttle, handlers } satisfies ComplianceHooks
})
