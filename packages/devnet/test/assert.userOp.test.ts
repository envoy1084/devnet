import { assert, describe, layer } from "@effect/vitest"
import {
  DevnetAssertionError,
  userOpEmitted,
  userOpReverted,
  userOpRevertedWith,
  userOpRevertedWithCustomError,
  userOpSponsored,
  userOpSucceeded
} from "devnet/assert"
import * as Bundler from "devnet/effect/Bundler"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Snapshot from "devnet/effect/Snapshot"
import { aa } from "devnet/modules/aa"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { encodeFunctionData } from "viem"
import { privateKeyToAccount } from "viem/accounts"

import { anvilServices } from "./anvil.test-utils.ts"
import { counterAbi, counterBytecode } from "./fixtures/contracts/counter.ts"
import { errorsAbi, errorsBytecode } from "./fixtures/contracts/errors.ts"

class Local extends Devnet.make("assert-userop").add({ l1: Chain.ethereum() }).enable(
  aa({
    chains: ["l1"],
    entryPoints: ["0.6", "0.7", "0.8"],
    accounts: ["simple"],
    bundler: Bundler.dev({ bundling: "manual" })
  })
) {}

let label = 0xe100
const ownerOf = () => privateKeyToAccount(`0x${(label++).toString(16).padStart(64, "0")}`)

const l1Chain = Devnet.chain(Local, "l1")
const isolated = <A, E, R>(body: (l1: Effect.Success<typeof l1Chain>) => Effect.Effect<A, E, R>) =>
  Effect.scoped(Effect.gen(function*() {
    const l1 = yield* l1Chain
    yield* Effect.acquireRelease(
      Effect.orDie(Snapshot.take(Local)),
      (snapshot) => Effect.orDie(Snapshot.revert(Local, snapshot))
    )
    return yield* body(l1)
  }))

const contracts = (l1: Effect.Success<typeof l1Chain>) =>
  Effect.all({
    counter: l1.deploy({
      artifact: { abi: counterAbi, bytecode: counterBytecode },
      args: [BigInt(0)],
      label: "Counter"
    }),
    errors: l1.deploy({ artifact: { abi: errorsAbi, bytecode: errorsBytecode }, label: "Errors" })
  })

// Estimation refuses a reverting call, so ops expected to revert fix their gas.
const gas = {
  callGasLimit: BigInt(200_000),
  verificationGasLimit: BigInt(500_000),
  preVerificationGas: BigInt(60_000),
  paymasterVerificationGasLimit: BigInt(100_000),
  paymasterPostOpGasLimit: BigInt(100_000)
}

const failure = (promise: Promise<unknown>) =>
  promise.then(() => undefined, (error: unknown) => error as DevnetAssertionError)

describe("user operation assertions", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      for (const version of ["0.6", "0.8"] as const) {
        it.effect(`asserts a sponsored operation's success and its own events on v${version}`, () =>
          isolated((l1) =>
            Effect.gen(function*() {
              const { counter } = yield* contracts(l1)
              const account = yield* l1.aa.accounts.simple({ owner: ownerOf(), entryPoint: version })
              const sent = yield* l1.aa.sendUserOperation({
                account,
                calls: [{
                  to: counter.address,
                  data: encodeFunctionData({ abi: counterAbi, functionName: "increment" })
                }],
                sponsor: true
              })

              yield* Effect.promise(async () => {
                const outcome = await userOpSucceeded(l1.client, sent)
                assert.strictEqual(outcome.sender, account.address)
                await userOpSponsored(l1.client, sent.hash, l1.aa.paymaster!.addresses[version])
                await userOpEmitted(l1.client, sent, counter, "Incremented", { by: account.address, count: BigInt(1) })
              })
            })
          ))
      }

      it.effect("decodes a reverted operation's call", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const { errors } = yield* contracts(l1)
            const account = yield* l1.aa.accounts.simple({ owner: ownerOf(), entryPoint: "0.7" })
            const send = (functionName: "custom" | "requireReason") =>
              l1.aa.sendUserOperation({
                account,
                calls: [{
                  to: errors.address,
                  data: functionName === "custom"
                    ? encodeFunctionData({ abi: errorsAbi, functionName, args: [BigInt(1), BigInt(2)] })
                    : encodeFunctionData({ abi: errorsAbi, functionName })
                }],
                sponsor: true,
                gas,
                allowFailure: true
              })
            const custom = yield* send("custom")
            const reason = yield* send("requireReason")

            yield* Effect.promise(async () => {
              await userOpRevertedWithCustomError(l1.client, custom, errors, "Insufficient")
              await userOpRevertedWith(l1.client, reason.hash, "Errors: nope")
              assert.deepInclude(await userOpReverted(l1.client, custom), {
                errorName: "Insufficient",
                contract: "Errors"
              })
              const notSucceeded = await failure(userOpSucceeded(l1.client, custom))
              assert.include(notSucceeded!.message, "reverted with Insufficient(1n, 2n)")
            })
          })
        ))

      it.effect("matches only an operation's own events when two share a bundle", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const { counter } = yield* contracts(l1)
            const [first, second] = yield* Effect.all([
              l1.aa.accounts.simple({ owner: ownerOf(), entryPoint: "0.7" }),
              l1.aa.accounts.simple({ owner: ownerOf(), entryPoint: "0.7" })
            ])
            const call = {
              to: counter.address,
              data: encodeFunctionData({ abi: counterAbi, functionName: "increment" })
            }
            // Sent without flushing: manual bundling puts both in one bundle.
            const hashes = yield* l1.use(() =>
              Promise.all(
                [first, second].map((account) =>
                  l1.aa.bundler!.client({ account, sponsor: true }).sendUserOperation({ calls: [call] })
                )
              )
            )
            yield* l1.aa.bundler!.flush
            const outcomes = yield* Effect.promise(() =>
              Promise.all(hashes.map((hash) => userOpSucceeded(l1.client, hash)))
            )
            const crossed = yield* Effect.promise(() =>
              failure(userOpEmitted(l1.client, hashes[0]!, counter, "Incremented", { by: second.address }))
            )

            assert.strictEqual(outcomes[0]!.transactionHash, outcomes[1]!.transactionHash)
            yield* Effect.promise(() =>
              userOpEmitted(l1.client, hashes[0]!, counter, "Incremented", { by: first.address })
            )
            assert.instanceOf(crossed, DevnetAssertionError)
          })
        ))
    }
  )
})
