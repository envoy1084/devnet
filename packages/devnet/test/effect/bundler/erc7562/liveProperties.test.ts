import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { entryPoint07Address, formatUserOperationRequest } from "viem/account-abstraction"

import { anvilServices } from "../../../anvil.test-utils.ts"
import { aaContracts } from "../bundler.test-utils.ts"
import type { Case } from "./cases.ts"
import { deployProbes, operationFor } from "./probes.ts"

class Local extends Devnet.make("erc7562-live-properties").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

const Op = Schema.Struct({
  sponsor: Schema.Literals(["none", "staked", "unstaked"]),
  action: Schema.Literals(["", "TIMESTAMP"])
})

describe("ERC-7562 properties on anvil", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect.prop(
        "receipts exist exactly for the admitted ops, and reputation counts them",
        { ops: Schema.Array(Op).check(Schema.isMinLength(1), Schema.isMaxLength(4)) },
        ({ ops }) =>
          Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Local, "l1")
            yield* Effect.acquireRelease(Effect.orDie(l1.snapshot), (snapshot) => Effect.orDie(l1.revert(snapshot)))
            const probes = yield* deployProbes(l1)
            const bundler = yield* DevBundler.make({ rpc: l1, validation: "full", bundling: "manual", http: false })
            const sent = yield* Effect.forEach(ops, (op, index) =>
              Effect.gen(function*() {
                const scenario: Case = op.sponsor === "none"
                  ? { action: op.action, entity: "account", staked: false, expect: "" }
                  : { action: op.action, entity: "paymaster", staked: op.sponsor === "staked", expect: "" }
                const exit = yield* Effect.exit(bundler.request({
                  method: "eth_sendUserOperation",
                  params: [
                    formatUserOperationRequest(yield* operationFor(l1, probes, scenario, BigInt(index + 1))),
                    entryPoint07Address
                  ]
                }))
                return { op, exit }
              }))
            yield* bundler.flush
            const receipts = yield* Effect.forEach(
              sent.filter(({ exit }) => Exit.isSuccess(exit)),
              ({ exit }) =>
                bundler.request({
                  method: "eth_getUserOperationReceipt",
                  params: [(exit as Exit.Success<unknown>).value]
                })
            )
            const reputation = yield* bundler.reputation.dump(entryPoint07Address)
            const counted = (address: string) =>
              reputation.find((entry) => entry.address.toLowerCase() === address.toLowerCase())

            const counters = (address: string) => ({
              opsSeen: counted(address)?.opsSeen ?? 0,
              opsIncluded: counted(address)?.opsIncluded ?? 0
            })
            const landed = (sponsor: typeof Op.Type["sponsor"]) => {
              const count = sent.filter(({ exit, op }) => op.sponsor === sponsor && Exit.isSuccess(exit)).length
              return { opsSeen: count, opsIncluded: count }
            }

            // Admitted exactly when validation keeps to the rules; every admitted op landed.
            assert.deepStrictEqual(sent.map(({ exit }) => Exit.isSuccess(exit)), sent.map(({ op }) => op.action === ""))
            assert.deepStrictEqual(
              receipts.map((receipt) => (receipt as { readonly success: boolean }).success),
              receipts.map(() => true)
            )
            assert.deepStrictEqual(
              { staked: counters(probes.paymasters.staked), unstaked: counters(probes.paymasters.unstaked) },
              { staked: landed("staked"), unstaked: landed("unstaked") }
            )
          }).pipe(Effect.scoped),
        { timeout: 120_000, arbitrary: { runs: 10 } }
      )
    }
  )
})
