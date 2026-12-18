/**
 * The mock paymaster's sponsorship policies and their counters, as one immutable value in a `Ref`: an isolation
 * participant snapshots it by reference and puts it back on revert, so `maxOps` counts per test and a test's
 * `setPolicy` ends with it.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Ref from "effect/Ref"
import type { Address } from "viem"

import { BundlerRpcError, internal, invalidParams } from "../../../../effect/internal/bundler/errors.ts"
import type * as Isolation from "../../../../effect/Isolation.ts"

/**
 * What a policy's `sponsor` function decides on.
 *
 * @internal
 */
export interface SponsorRequest {
  readonly userOperation: Readonly<Record<string, unknown>>
  readonly entryPoint: Address
  readonly chainId: number
  readonly context: unknown
}

/** @internal */
export interface Policy {
  readonly id: string
  readonly sponsor: "always" | "never" | ((request: SponsorRequest) => boolean | Promise<boolean>)
  readonly senders?: ReadonlyArray<Address> | undefined
  readonly maxOps?: number | undefined
}

/** @internal */
export interface State {
  readonly policies: ReadonlyArray<Policy>
  readonly counts: ReadonlyMap<string, number>
}

/**
 * JSON-RPC error code of a denied sponsorship, with the policy's id as `data.policy`.
 */
const deniedCode = -32000

const denied = (policy: string, why: string) =>
  new BundlerRpcError({ code: deniedCode, message: `paymaster: policy "${policy}" ${why}`, data: { policy } })

const quotaError = (policy: Policy, counts: State["counts"]) =>
  policy.maxOps !== undefined && (counts.get(policy.id) ?? 0) >= policy.maxOps
    ? denied(policy.id, `sponsored its ${policy.maxOps} operations`)
    : undefined

/** @internal */
export const defaultPolicies: ReadonlyArray<Policy> = [{ id: "devnet", sponsor: "always" }]

/**
 * The policies and their counters for one chain.
 *
 * @internal
 */
export const make = Effect.fnUntraced(function*(initial: ReadonlyArray<Policy>, chain: string) {
  const state = yield* Ref.make<State>({ policies: initial, counts: new Map() })

  const verdict = Effect.fnUntraced(
    function*(policy: Policy, request: SponsorRequest, counts: ReadonlyMap<string, number>) {
      const sender = String(request.userOperation.sender ?? "").toLowerCase()
      if (policy.senders !== undefined && !policy.senders.some((address) => address.toLowerCase() === sender)) {
        return yield* denied(policy.id, `does not sponsor ${request.userOperation.sender}`)
      }
      const error = quotaError(policy, counts)
      if (error !== undefined) return yield* error
      const sponsor = policy.sponsor
      const yes = sponsor === "always" ? true : sponsor === "never" ? false : yield* Effect.tryPromise({
        try: async () => sponsor(request),
        catch: (cause) => internal(`paymaster: policy "${policy.id}" failed: ${String(cause)}`)
      })
      if (!yes) return yield* denied(policy.id, "declined")
      return policy
    }
  )

  return {
    /** The policy the request names (its first one otherwise), when it sponsors the request. */
    decide: Effect.fnUntraced(function*(request: SponsorRequest, policyId: string | undefined) {
      const { counts, policies } = yield* Ref.get(state)
      const policy = policyId === undefined ? policies[0] : policies.find((candidate) => candidate.id === policyId)
      if (policy === undefined) {
        return yield* invalidParams(`paymaster: no sponsorship policy "${policyId ?? ""}"`)
      }
      return yield* verdict(policy, request, counts)
    }),
    /** The policies among `ids` that sponsor the request. */
    matching: Effect.fnUntraced(function*(request: SponsorRequest, ids: ReadonlyArray<string>) {
      const { counts, policies } = yield* Ref.get(state)
      const named = policies.filter((policy) => ids.includes(policy.id))
      return yield* Effect.filter(
        named,
        (policy) => Effect.match(verdict(policy, request, counts), { onFailure: () => false, onSuccess: () => true })
      )
    }),
    // Another request may have used the last slot while this one was signing.
    record: Effect.fnUntraced(function*(policy: Policy) {
      const error = yield* Ref.modify(state, (current): [BundlerRpcError | undefined, State] => {
        const error = quotaError(policy, current.counts)
        if (error !== undefined) return [error, current]
        const counts = new Map(current.counts).set(policy.id, (current.counts.get(policy.id) ?? 0) + 1)
        return [undefined, { ...current, counts }]
      })
      if (error !== undefined) return yield* error
    }),
    /** Replaces the policy with the same id, or adds it. */
    set: (policy: Policy) =>
      Ref.update(state, ({ counts, policies }) => ({
        counts,
        policies: policies.some((candidate) => candidate.id === policy.id)
          ? policies.map((candidate) => (candidate.id === policy.id ? policy : candidate))
          : [...policies, policy]
      })),
    participant: {
      identifier: `paymaster/${chain}`,
      kind: "module",
      chains: [chain],
      snapshot: Ref.get(state),
      revert: (token: unknown) => Ref.set(state, token as State)
    } satisfies Isolation.Participant
  }
})
