import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as DevBundler from "devnet/effect/DevBundler"
import * as Devnet from "devnet/effect/Devnet"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import { entryPoint07Address, formatUserOperationRequest } from "viem/account-abstraction"
import { privateKeyToAccount } from "viem/accounts"

import { anvilServices } from "../../../anvil.test-utils.ts"
import { aaContracts, entryPointAddress, signedOperation, simpleAccount } from "../bundler.test-utils.ts"
import { type Case, cases } from "./cases.ts"
import { caseName, deployProbes, operationFor } from "./probes.ts"

class Local extends Devnet.make("erc7562-rules").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}
class Prague extends Devnet.make("erc7562-prague").add({ l1: Chain.ethereum({ hardfork: "prague" }) }).enable(
  aaContracts(["l1"])
) {}

const entryPoint = { entryPoint: entryPoint07Address }

describe("ERC-7562 rules", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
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
              cases,
              (scenario, index) => operationFor(l1, probes, scenario, BigInt(0x20000 + index))
            )
            const mismatches = yield* Effect.forEach(cases, (scenario, index) =>
              Effect.exit(DevBundler.validate(bundler, ops[index]!, entryPoint)).pipe(Effect.map((exit) => {
                const found = Exit.isFailure(exit) ? "entrypoint" : exit.value.violations[0]?.rule ?? "ok"
                if (found === scenario.expect) {
                  return []
                }
                const all = Exit.isSuccess(exit)
                  ? exit.value.violations.map((violation) =>
                    violation.message
                  )
                  : []
                return [`${caseName(scenario)}: got ${found} ${JSON.stringify(all)}`]
              })), { concurrency: 8 })

            assert.deepStrictEqual(mismatches.flat(), [])
          }).pipe(Effect.scoped),
        { timeout: 180_000 }
      )

      it.effect("v0.6 operations name their factory from initCode", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const bundler = yield* DevBundler.make({ rpc: l1, validation: "full", bundling: "manual", http: false })
          const op = yield* l1.use(async (client) => {
            const account = await simpleAccount(client, "0.6", privateKeyToAccount(`0x${"06".repeat(32)}`))
            return signedOperation(account, "0.6", l1.chainId, { to: account.address })
          })
          const report = yield* DevBundler.validate(bundler, op, { entryPoint: entryPointAddress("0.6") })

          assert.deepStrictEqual(report.entities.map((entity) => entity.role), ["account", "factory"])
          assert.deepStrictEqual(report.violations, [])
        }).pipe(Effect.scoped))

      it.effect(
        "eth_sendUserOperation in full mode answers with the violation's code and message",
        () =>
          Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Local, "l1")
            const probes = yield* deployProbes(l1)
            const bundler = yield* DevBundler.make({ rpc: l1, validation: "full", bundling: "manual", http: false })
            const send = Effect.fnUntraced(function*(scenario: Case, salt: number) {
              const op = yield* operationFor(l1, probes, scenario, BigInt(salt))
              return yield* Effect.exit(bundler.request({
                method: "eth_sendUserOperation",
                params: [formatUserOperationRequest(op), entryPoint07Address]
              }))
            })
            const reasonOf = (exit: Exit.Exit<unknown, { readonly reason: unknown }>) =>
              Exit.isFailure(exit) && exit.cause.reasons[0]?._tag === "Fail"
                ? exit.cause.reasons[0].error.reason as { readonly code?: number; readonly reason?: string }
                : undefined

            const banned = reasonOf(
              yield* send({ action: "TIMESTAMP", entity: "paymaster", staked: true, expect: "" }, 0x30001)
            )
            const unstaked = reasonOf(
              yield* send({ action: "own_write", entity: "factory", staked: false, expect: "" }, 0x30002)
            )
            const write = reasonOf(
              yield* send({ action: "target_other_read", entity: "account", staked: false, expect: "" }, 0x30003)
            )
            const admitted = yield* send(
              { action: "target_assoc_write", entity: "account", staked: false, expect: "" },
              0x30004
            )

            assert.strictEqual(banned?.code, -32502)
            assert.strictEqual(banned?.reason, "paymaster uses banned opcode: TIMESTAMP (OP-011)")
            assert.strictEqual(unstaked?.code, -32502)
            assert.match(
              unstaked?.reason ?? "",
              /^factory must be staked: write of slot 0x0 in 0x[0-9a-f]{40} \(STO-031\)$/
            )
            assert.strictEqual(write?.code, -32502)
            assert.match(
              write?.reason ?? "",
              /^account must be staked: read of slot 0x[0-9a-f]+ in 0x[0-9a-f]{40} \(STO-033\)$/
            )
            assert.isTrue(Exit.isSuccess(admitted))
          }).pipe(Effect.scoped),
        { timeout: 60_000 }
      )
    }
  )
})

const p256: Case = { action: "precompile_p256", entity: "account", staked: false, expect: "" }
const ecrecover: Case = { action: "precompile_ecrecover", entity: "account", staked: false, expect: "" }

describe("ERC-7562 precompiles", () => {
  layer(Layer.provideMerge(Devnet.layer(Prague), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("P256VERIFY (0x100) is refused on a chain whose eth_config does not list it", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Prague, "l1")
          const probes = yield* deployProbes(l1)
          const bundler = yield* DevBundler.make({ rpc: l1, validation: "full", bundling: "manual", http: false })
          const report = yield* DevBundler.validate(
            bundler,
            yield* operationFor(l1, probes, p256, BigInt(1)),
            entryPoint
          )
          const recovered = yield* DevBundler.validate(
            bundler,
            yield* operationFor(l1, probes, ecrecover, BigInt(2)),
            entryPoint
          )

          assert.deepStrictEqual(report.violations.map((found) => found.rule), ["OP-062"])
          assert.strictEqual(report.violations[0]?.detail.address, "0x0000000000000000000000000000000000000100")
          assert.isTrue(recovered.ok)
        }).pipe(Effect.scoped))
    }
  )

  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("an explicit allowlist replaces the chain's", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const probes = yield* deployProbes(l1)
          const bundler = yield* DevBundler.make({
            rpc: l1,
            validation: "full",
            bundling: "manual",
            http: false,
            compliance: { precompiles: ["0x0000000000000000000000000000000000000001"] }
          })
          const report = yield* DevBundler.validate(
            bundler,
            yield* operationFor(l1, probes, p256, BigInt(3)),
            entryPoint
          )

          assert.deepStrictEqual(report.violations.map((found) => found.rule), ["OP-062"])
        }).pipe(Effect.scoped))
    }
  )
})
