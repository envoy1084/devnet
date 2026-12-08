import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { entryPoint07Address, formatUserOperationRequest } from "viem/account-abstraction"

import { anvilServices } from "../../../anvil.test-utils.ts"
import { aaContracts } from "../bundler.test-utils.ts"
import { cases } from "./cases.ts"
import { caseName, deployProbes, operationFor } from "./probes.ts"

class Local extends Devnet.make("erc7562-corpus").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

// Every case passes the EntryPoint's own validation (no ERC-7562 rules), except an entity running out of gas: the
// corpus exercises what ERC-7562 refuses, and only the rules can refuse it.
describe("ERC-7562 corpus", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect(
        "every probe action passes the EntryPoint's validation, except running out of gas",
        () =>
          Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Local, "l1")
            const probes = yield* deployProbes(l1)
            const bundler = yield* DevBundler.make({ rpc: l1, validation: "entrypoint", bundling: "manual" })
            const failures: Array<string> = []
            for (const [index, scenario] of cases.entries()) {
              const op = yield* operationFor(l1, probes, scenario, BigInt(index + 1))
              const outcome = yield* bundler.request({
                method: "eth_estimateUserOperationGas",
                params: [formatUserOperationRequest(op), entryPoint07Address]
              }).pipe(Effect.as("ok"), Effect.catch((error) => Effect.succeed(error.message.slice(0, 120))))
              const expected = scenario.expect === "entrypoint" ? "refused" : "ok"
              if ((outcome === "ok") !== (expected === "ok")) failures.push(`${caseName(scenario)}: ${outcome}`)
            }

            assert.deepStrictEqual(failures, [])
            assert.strictEqual(cases.length, 2 * 3 * 37 + 2)
          }).pipe(Effect.scoped),
        { timeout: 120_000 }
      )
    }
  )
})
