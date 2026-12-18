import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import { entryPoints } from "devnet/effect/internal/bundler/entryPoints"
import { validationTrace } from "devnet/effect/internal/bundler/erc7562/trace"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import { entryPoint07Address } from "viem/account-abstraction"

import { anvilServices } from "../../../anvil.test-utils.ts"
import { aaContracts } from "../bundler.test-utils.ts"
import { type Case, cases, type Entity } from "./cases.ts"
import { bothTraces } from "./collector.test-utils.ts"
import { caseName, deployProbes, operationFor } from "./probes.ts"

// Opcode 0x44 keeps the name anvil gives it.
const opcodeOf = (action: string) => (action === "PREVRANDAO" ? "DIFFICULTY" : action)
const banned = (scenario: Case) => scenario.expect === "OP-011" && scenario.action !== "CREATE"

// Each entity gets a separate anvil. The writes that prepare one corpus cannot race another worker's traces.
export const testEntity = (entity: Entity) =>
  describe(`ERC-7562 ${entity}`, () => {
    class Local extends Devnet.make(`erc7562-${entity}`).add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}
    const scenarios = cases.filter((scenario) => scenario.entity === entity)
    const unstaked = scenarios.filter((scenario) => !scenario.staked)
    const entryPoint = { entryPoint: entryPoint07Address }

    layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
      (it) => {
        it.effect(
          "the JS collector matches the struct logger over the corpus, and phases hold each entity's frames",
          () =>
            Effect.gen(function*() {
              const l1 = yield* Devnet.chain(Local, "l1")
              const probes = yield* deployProbes(l1)
              // Preparing a case mines transactions, one case at a time; tracing only reads, so cases trace at once.
              const ops = yield* Effect.forEach(
                unstaked,
                (scenario, index) => operationFor(l1, probes, scenario, BigInt(0x10000 + index))
              )
              const traces = yield* Effect.forEach(
                ops,
                (op) => bothTraces({ client: l1.client, url: l1.rpcUrl }, "0.7", op),
                { concurrency: 4 }
              )
              for (const [index, scenario] of unstaked.entries()) {
                const { js, struct } = traces[index]!
                assert.deepStrictEqual(js, struct, caseName(scenario))

                const trace = validationTrace(js, entryPoints["0.7"].address)
                const expected = scenario.entity === "factory"
                  ? ["factory", "account"]
                  : scenario.entity === "paymaster"
                  ? ["account", "paymaster"]
                  : ["account"]
                if (scenario.action !== "oog") {
                  assert.deepStrictEqual(trace.phases.map((phase) => phase.entity), expected, caseName(scenario))
                }
                if (banned(scenario)) {
                  const counts = trace.phases.map((phase) =>
                    phase.frames.reduce((sum, frame) => sum + (frame.opcodes[opcodeOf(scenario.action)] ?? 0), 0)
                  )
                  assert.deepStrictEqual(
                    counts.map((count) => count > 0),
                    expected.map((entity) => entity === scenario.entity),
                    caseName(scenario)
                  )
                }
              }
            }).pipe(Effect.scoped),
          { timeout: 120_000 }
        )

        it.effect(
          "full validation reports each corpus case's rule first, and nothing for allowed cases",
          () =>
            Effect.gen(function*() {
              const l1 = yield* Devnet.chain(Local, "l1")
              const probes = yield* deployProbes(l1)
              const bundler = yield* DevBundler.make({ rpc: l1, validation: "full", bundling: "manual", http: false })
              // Preparing a case mines transactions, so it runs one case at a time; validation only reads, so the
              // cases validate at once.
              const ops = yield* Effect.forEach(
                scenarios,
                (scenario, index) => operationFor(l1, probes, scenario, BigInt(0x20000 + index))
              )
              const mismatches = yield* Effect.forEach(scenarios, (scenario, index) =>
                Effect.exit(DevBundler.validate(bundler, ops[index]!, entryPoint)).pipe(Effect.map((exit) => {
                  const found = Exit.isFailure(exit) ? "entrypoint" : exit.value.violations[0]?.rule ?? "ok"
                  if (found === scenario.expect) {
                    return []
                  }
                  const all = Exit.isSuccess(exit)
                    ? exit.value.violations.map((violation) => violation.message)
                    : []
                  return [`${caseName(scenario)}: got ${found} ${JSON.stringify(all)}`]
                })), { concurrency: 8 })

              assert.deepStrictEqual(mismatches.flat(), [])
            }).pipe(Effect.scoped),
          { timeout: 180_000 }
        )
      }
    )
  })
