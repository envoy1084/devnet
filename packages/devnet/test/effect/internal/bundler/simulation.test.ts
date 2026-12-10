import { assert, describe, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { privateKeyToAccount } from "viem/accounts"

import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { entryPoints } from "devnet/effect/internal/bundler/entryPoints"
import { simulateHandleOp, simulateValidation } from "devnet/effect/internal/bundler/simulation"

import { anvilServices } from "../../../anvil.test-utils.ts"
import {
  aaContracts,
  signedOperation,
  simpleAccount,
  type Version,
  versions
} from "../../bundler/bundler.test-utils.ts"

class Local extends Devnet.make("simulation").add({ l1: Chain.ethereum() }).enable(aaContracts(["l1"])) {}

const owner = privateKeyToAccount("0x0000000000000000000000000000000000000000000000000000000000000a11")
const other = privateKeyToAccount("0x0000000000000000000000000000000000000000000000000000000000000b0b")
const recipient = "0x00000000000000000000000000000000000000aa"

// `owner`'s operation carrying a signature from `other`.
const forgedOperation = (l1: Chain.Handle, version: Version) =>
  l1.use(async (client) => {
    const signed = await signedOperation(await simpleAccount(client, version, owner), version, l1.chainId, {
      to: recipient
    })
    const forged = await signedOperation(await simpleAccount(client, version, other), version, l1.chainId, {
      to: recipient
    })
    return { ...signed, signature: forged.signature }
  })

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
      }

      it.effect("reports a signature from another key in v0.6's result", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")
          const op = yield* forgedOperation(l1, "0.6")
          const result = yield* simulateValidation(l1.client, entryPoints["0.6"], op)

          assert.isTrue(result.accountSigFailed)
        }))

      it.effect.each(["0.7", "0.8", "0.9"] as const)(
        "refuses a signature from another key with AA24 on EntryPoint v%s",
        (version) =>
          Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Local, "l1")
            const op = yield* forgedOperation(l1, version)
            const error = yield* Effect.flip(simulateValidation(l1.client, entryPoints[version], op))

            assert.strictEqual(error.code, -32507)
          })
      )
    }
  )
})
