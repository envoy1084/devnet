import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { entryPoints } from "devnet/effect/internal/bundler/entryPoints"
import { CollectorFailed, collectorSource, traceJs } from "devnet/effect/internal/bundler/erc7562/collector"
import { validationTrace } from "devnet/effect/internal/bundler/erc7562/trace"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { concat, type Hex } from "viem"
import { privateKeyToAccount } from "viem/accounts"

import { anvilServices } from "../../../anvil.test-utils.ts"
import { aaContracts, signedOperation, simpleAccount, type Version } from "../bundler.test-utils.ts"
import type { Case } from "./cases.ts"
import { bothTraces, callOf, overrideOf } from "./collector.test-utils.ts"
import { deployProbes, operationFor } from "./probes.ts"

class Local extends Devnet.make("erc7562-collector").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

describe("ERC-7562 collector", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect.each(["0.6", "0.7", "0.9"] as const satisfies ReadonlyArray<Version>)(
        "matches over a SimpleAccount deployment on EntryPoint v%s",
        (version) =>
          Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Local, "l1")
            const op = yield* l1.use(async (client) => {
              const account = await simpleAccount(client, version, privateKeyToAccount(`0x${"7a".repeat(32)}`))
              return signedOperation(account, version, l1.chainId, { to: account.address })
            })
            const { js, struct } = yield* bothTraces({ client: l1.client, url: l1.rpcUrl }, version, op)
            const trace = validationTrace(js, entryPoints[version].address)

            assert.deepStrictEqual(js, struct)
            assert.deepStrictEqual(trace.phases.map((phase) => phase.entity), ["factory", "account"])
            assert.isAbove(trace.keccak.length, 0)
          })
      )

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
          const cause = yield* traceJs(l1.client, callOf("0.7", op), {
            stateOverride: yield* overrideOf(l1.client, "0.7"),
            tracer: throwing
          }).pipe(Effect.sandbox, Effect.flip)
          const defect = Cause.squash(cause)

          assert.instanceOf(defect, CollectorFailed)
          assert.include((defect as CollectorFailed).message, "probe tracer failure")
        }).pipe(Effect.scoped))
    }
  )
})
