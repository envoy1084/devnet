/**
 * A bundle's dry run (filterOps): its `handleOps` or `handleAggregatedOps` in an `eth_call`, dropping the operation
 * a `FailedOp` names, or an aggregator's operations when their aggregate signature fails, until the rest passes.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import { type Address, type Client, decodeErrorResult, numberToHex } from "viem"

import { bundleCalldata } from "./aggregation.ts"
import type { EntryPoint } from "./entryPoints.ts"
import { internal } from "./errors.ts"
import type { Entry } from "./mempool.ts"
import { attempt } from "./node.ts"
import { delegationOverride } from "./validation.ts"

/**
 * What left the bundle, and why; `failedOp` marks an op the EntryPoint refused in the bundle (GREP-040).
 *
 * @internal
 */
export interface Rejected {
  readonly entry: Entry
  readonly reason: string
  readonly failedOp: boolean
}

/**
 * Runs `candidates` as a bundle from `executor` until they pass; the passing ops in calldata order, and the dropped.
 *
 * @internal
 */
export const filterBundle = Effect.fnUntraced(function*(
  client: Client,
  entryPoint: EntryPoint,
  executor: Address,
  bundle: ReadonlyArray<Entry>
) {
  let candidates = [...bundle]
  const rejected: Array<Rejected> = []
  while (candidates.length > 0) {
    const calldata = yield* bundleCalldata(client, entryPoint, candidates, executor)
    // FailedOp counts operations in calldata order (grouped by aggregator).
    candidates = [...calldata.ordered]
    const outcome = yield* attempt(client, "eth_call", [
      { from: executor, to: entryPoint.address, data: calldata.data, gas: numberToHex(30_000_000) },
      "latest",
      Object.assign({}, ...candidates.map((entry) => delegationOverride(entry.op) ?? {}))
    ])
    if (outcome.status === "success") break
    const failure = (() => {
      try {
        return decodeErrorResult({ abi: entryPoint.abi, data: outcome.data })
      } catch {
        return undefined
      }
    })()
    if (failure?.errorName === "SignatureValidationFailed") {
      const aggregator = String(failure.args![0]).toLowerCase()
      const refused = candidates.filter((entry) => entry.aggregation?.aggregator.toLowerCase() === aggregator)
      candidates = candidates.filter((entry) => !refused.includes(entry))
      rejected.push(...refused.map((entry) => ({ entry, reason: "aggregate signature failed", failedOp: false })))
      continue
    }
    if (failure === undefined || !failure.errorName.startsWith("FailedOp")) {
      return yield* internal(`handleOps reverted: ${outcome.message}`, outcome.data)
    }
    const index = Number(failure.args![0])
    rejected.push({ entry: candidates[index]!, reason: String(failure.args![1]), failedOp: true })
    candidates = candidates.filter((_, position) => position !== index)
  }
  return { candidates, rejected }
})
