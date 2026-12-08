import { assert, describe, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { privateKeyToAccount } from "viem/accounts"

import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { entryPoints } from "devnet/effect/internal/bundler/entryPoints"
import { simulateHandleOp, simulateValidation } from "devnet/effect/internal/bundler/simulation"

import { anvilServices } from "../../../anvil.test-utils.ts"
import { aaContracts, signedOperation, simpleAccount, versions } from "../../bundler/bundler.test-utils.ts"

class Local extends Devnet.make("simulation").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

const owner = privateKeyToAccount("0x0000000000000000000000000000000000000000000000000000000000000a11")
const other = privateKeyToAccount("0x0000000000000000000000000000000000000000000000000000000000000b0b")
const recipient = "0x00000000000000000000000000000000000000aa"

describe("bundler simulation", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      for (const version of versions) {
        it.effect(`validates and simulates a SimpleAccount deploy op on EntryPoint v${version}`, () =>
          Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Local, "l1")
            const entryPoint = entryPoints[version]
            const op = yield* l1.use(async (client) =>
              signedOperation(await simpleAccount(client, version, owner), version, l1.chainId, { to: recipient })
            )

            const validation = yield* simulateValidation(l1.client, entryPoint, op)
            const execution = yield* simulateHandleOp(l1.client, entryPoint, op)

            assert.isFalse(validation.accountSigFailed)
            assert.isAbove(Number(validation.preOpGas), 0)
            assert.isAbove(Number(execution.preOpGas), 0)
            assert.isDefined(execution.execution)
            assert.isUndefined(execution.execution?.error)
          }))

        it.effect(`reports a signature from another key as failed on EntryPoint v${version}`, () =>
          Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Local, "l1")
            const entryPoint = entryPoints[version]
            const op = yield* l1.use(async (client) => {
              const account = await simpleAccount(client, version, owner)
              const signed = await signedOperation(account, version, l1.chainId, { to: recipient })
              const forged = await signedOperation(await simpleAccount(client, version, other), version, l1.chainId, {
                to: recipient
              })
              return { ...signed, signature: forged.signature }
            })

            const result = yield* Effect.result(simulateValidation(l1.client, entryPoint, op))

            // v0.6 reports the failed signature in its result; v0.7+ too (sigFailed), never as a node error.
            if (result._tag === "Success") assert.isTrue(result.success.accountSigFailed)
            else assert.include(result.failure.message, "AA")
          }))
      }
    }
  )
})
