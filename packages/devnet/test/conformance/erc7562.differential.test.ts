import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import * as Sidecar from "devnet/effect/Sidecar"
import { aa, alto } from "devnet/modules/aa"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import { entryPoint07Address, formatUserOperationRequest } from "viem/account-abstraction"

import { anvilServices } from "../anvil.test-utils.ts"
import { cases } from "../effect/bundler/erc7562/cases.ts"
import { caseName, deployProbes, operationFor } from "../effect/bundler/erc7562/probes.ts"
import { divergences } from "./divergences.ts"

class Differential extends Devnet.make("erc7562-differential").add({ l1: Chain.ethereum() }).enable(
  aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"], bundler: alto({ safeMode: true }) })
) {}

// The ERC-7769 code a bundler answered with, or "ok".
const answerOf = (exit: Exit.Exit<unknown, unknown>): string => {
  if (Exit.isSuccess(exit)) return "ok"
  for (let cause: unknown = Exit.isFailure(exit) ? exit.cause.reasons[0] : undefined; cause !== undefined;) {
    const record = cause as {
      readonly code?: unknown
      readonly error?: unknown
      readonly reason?: unknown
      readonly cause?: unknown
    }
    if (typeof record.code === "number") return String(record.code)
    cause = record.error ?? record.reason ?? record.cause
  }
  return "failed"
}

const services = Layer.provideMerge(Sidecar.layerProcess, anvilServices)

describe("ERC-7562: the dev bundler against Alto's safe mode", () => {
  layer(Layer.provideMerge(Devnet.layer(Differential), services), {
    timeout: "120 seconds",
    excludeTestServices: true
  })(
    (it) => {
      it.effect("every corpus case gets the same answer, but for the listed divergences", () =>
        Effect.gen(function*() {
          const l1 = (yield* Devnet.chain(Differential, "l1")) as any
          const probes = yield* deployProbes(l1)
          const dev = yield* DevBundler.make({ rpc: l1, validation: "full", bundling: "manual", http: false })
          const altoClient = l1.aa.bundler.client()
          const found: Record<string, string> = {}
          for (const [index, scenario] of cases.entries()) {
            const op = formatUserOperationRequest(yield* operationFor(l1, probes, scenario, BigInt(0x40000 + index)))
            const params = [op, entryPoint07Address]
            const devAnswer = answerOf(yield* Effect.exit(dev.request({ method: "eth_sendUserOperation", params })))
            const altoAnswer = answerOf(
              yield* Effect.exit(
                Effect.tryPromise(() => altoClient.request({ method: "eth_sendUserOperation", params }))
              )
            )
            // Each case on its own: no mempool limit carries over.
            yield* dev.request({ method: "debug_bundler_clearState" })
            yield* Effect.promise(() => altoClient.request({ method: "debug_bundler_clearState" }))
            if (devAnswer !== altoAnswer) found[caseName(scenario)] = `dev ${devAnswer}, alto ${altoAnswer}`
          }

          const unlisted = Object.keys(found).filter((name) => divergences[name] === undefined)
          const agreeing = Object.keys(divergences).filter((name) => found[name] === undefined)
          assert.deepStrictEqual(unlisted.map((name) => `${name}: ${found[name]}`), [], "divergences to explain")
          assert.deepStrictEqual(agreeing, [], "listed divergences that agree now")
        }).pipe(Effect.scoped), { timeout: 600_000 })
    }
  )
})
