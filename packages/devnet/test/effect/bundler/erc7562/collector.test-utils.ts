import { structOf } from "devnet/effect/internal/bundler/codec"
import { entryPoints } from "devnet/effect/internal/bundler/entryPoints"
import { structClient, traceJs, traceStruct } from "devnet/effect/internal/bundler/erc7562/collector"
import { simulationCall, simulationOverride, type StateOverride } from "devnet/effect/internal/bundler/simulation"
import * as Effect from "effect/Effect"
import type { Client } from "viem"
import type { UserOperation } from "viem/account-abstraction"

import type { Version } from "../bundler.test-utils.ts"

export const callOf = (version: Version, op: UserOperation) => {
  const entryPoint = entryPoints[version]
  const struct = structOf(op as never, version)
  return simulationCall(
    entryPoint,
    "simulateValidation",
    entryPoint.simulations === undefined ? [struct] : [[], struct]
  )
}

export const overrideOf = (client: Client, version: Version, extra: StateOverride = {}) =>
  Effect.map(simulationOverride(client, entryPoints[version]), (override) => ({ ...override, ...extra }))

// Both collectors over the same validation: the struct logger is the oracle.
export const bothTraces = Effect.fnUntraced(function*(
  { client, url }: { readonly client: Client; readonly url: string },
  version: Version,
  op: UserOperation,
  extra?: StateOverride
) {
  const call = callOf(version, op)
  const override = yield* overrideOf(client, version, extra)
  const js = yield* traceJs(client, call, { stateOverride: override })
  const struct = yield* traceStruct(structClient(url), call, { stateOverride: override })
  return { js, struct }
})
