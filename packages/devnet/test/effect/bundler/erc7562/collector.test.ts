import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { structOf } from "devnet/effect/internal/bundler/codec"
import { entryPoints } from "devnet/effect/internal/bundler/entryPoints"
import {
  CollectorFailed,
  collectorSource,
  structClient,
  traceJs,
  traceStruct
} from "devnet/effect/internal/bundler/erc7562/collector"
import { validationTrace } from "devnet/effect/internal/bundler/erc7562/trace"
import { simulationCall, simulationOverride, type StateOverride } from "devnet/effect/internal/bundler/simulation"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import { type Client, concat, type Hex } from "viem"
import type { UserOperation } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import { anvilServices } from "../../../anvil.test-utils.ts"
import { aaContracts, signedOperation, simpleAccount, type Version } from "../bundler.test-utils.ts"
import { type Case, cases } from "./cases.ts"
import { caseName, deployProbes, operationFor } from "./probes.ts"

class Local extends Devnet.make("erc7562-collector").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

const callOf = (version: Version, op: UserOperation) => {
  const entryPoint = entryPoints[version]
  const struct = structOf(op as never, version)
  return simulationCall(
    entryPoint,
    "simulateValidation",
    entryPoint.simulations === undefined ? [struct] : [[], struct]
  )
}

const overrideOf = (client: Client, version: Version, extra: StateOverride = {}) =>
  Effect.map(simulationOverride(client, entryPoints[version]), (override) => ({ ...override, ...extra }))

// Both collectors over the same validation: the struct logger is the oracle.
const bothTraces = Effect.fnUntraced(function*(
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

const unstaked = cases.filter((scenario) => !scenario.staked)
// Opcode 0x44 keeps the name anvil gives it.
const opcodeOf = (action: string) => (action === "PREVRANDAO" ? "DIFFICULTY" : action)
const banned = (scenario: Case) => scenario.expect === "OP-011" && scenario.action !== "CREATE"

describe("ERC-7562 collector", () => {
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

      it.effect("matches over SimpleAccount deployments on EntryPoints v0.6, v0.7 and v0.9", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          for (const version of ["0.6", "0.7", "0.9"] as const) {
            const op = yield* l1.use(async (client) => {
              const account = await simpleAccount(client, version, privateKeyToAccount(`0x${"7a".repeat(32)}`))
              return signedOperation(account, version, l1.chainId, { to: account.address })
            })
            const { js, struct } = yield* bothTraces({ client: l1.client, url: l1.rpcUrl }, version, op)
            const trace = validationTrace(js, entryPoints[version].address)

            assert.deepStrictEqual(js, struct, version)
            assert.deepStrictEqual(trace.phases.map((phase) => phase.entity), ["factory", "account"], version)
            assert.isAbove(trace.keccak.length, 0)
          }
        }))

      it.effect("flags an EIP-7702 delegated sender, the same in both collectors", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const probes = yield* deployProbes(l1)
          const scenario: Case = { action: "", entity: "account", staked: false, expect: "ok" }
          const implementation = yield* operationFor(l1, probes, scenario, BigInt(0x7702))
          const sender = privateKeyToAccount(`0x${"77".repeat(32)}`).address
          const delegation = {
            [sender]: { code: concat(["0xef0100", implementation.sender]), balance: "0xde0b6b3a7640000" as Hex }
          }
          const { js, struct } = yield* bothTraces({ client: l1.client, url: l1.rpcUrl }, "0.7", {
            ...implementation,
            sender
          }, delegation)

          assert.deepStrictEqual(js, struct)
          assert.include(js.delegated, sender.toLowerCase())
        }).pipe(Effect.scoped))

      it.effect("an error inside the JS tracer is a CollectorFailed defect, never a pass", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const probes = yield* deployProbes(l1)
          const scenario: Case = { action: "TIMESTAMP", entity: "paymaster", staked: false, expect: "OP-011" }
          const op = yield* operationFor(l1, probes, scenario, BigInt(0xbad))
          const throwing = collectorSource.replace(
            "frame.steps++",
            "frame.steps++; if (op === \"TIMESTAMP\") throw new Error(\"probe tracer failure\")"
          )
          const exit = yield* Effect.exit(
            traceJs(l1.client, callOf("0.7", op), {
              stateOverride: yield* overrideOf(l1.client, "0.7"),
              tracer: throwing
            })
          )

          assert.isTrue(Exit.isFailure(exit))
          const defect = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined
          assert.instanceOf(defect, CollectorFailed)
          assert.include((defect as CollectorFailed).message, "probe tracer failure")
        }).pipe(Effect.scoped))
    }
  )
})
