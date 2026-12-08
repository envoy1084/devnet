import { assert, describe, layer } from "@effect/vitest"
import { DevnetAssertionError } from "devnet/assert"
import * as Assert from "devnet/effect/Assert"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as DevnetError from "devnet/effect/DevnetError"
import * as Snapshot from "devnet/effect/Snapshot"
import * as Trace from "devnet/effect/Trace"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import { encodeFunctionData, parseEther } from "viem"

import { anvilServices } from "../anvil.test-utils.ts"
import { counterAbi, counterBytecode } from "../fixtures/contracts/counter.ts"
import { errorsAbi, errorsBytecode } from "../fixtures/contracts/errors.ts"

class Local extends Devnet.make("effect-assert").add({ l1: Chain.ethereum() }) {}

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

describe("Assert", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("asserts on effects: a revert as the effect's failure, an event from a send", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const { counter, errors } = yield* contracts(l1)
            yield* Assert.revertWithCustomErrorWithArgs(
              l1,
              l1.use(() => errors.contract.read.custom([BigInt(1), BigInt(2)])),
              errors,
              "Insufficient",
              [BigInt(1), BigInt(2)]
            )
            yield* Assert.revertWith(l1, l1.use(() => errors.contract.read.requireReason()), "Errors: nope")
            const sent = l1.send({
              to: counter.address,
              data: encodeFunctionData({ abi: counterAbi, functionName: "increment" })
            })
            yield* Assert.emitWithArgs(l1, sent, counter, "Incremented", { count: BigInt(1) })
            yield* Assert.balancesHaveChanged(
              l1,
              l1.send({ to: l1.accounts[1]!.address, value: parseEther("1") }),
              [{ address: l1.accounts[1]!.address, amount: parseEther("1") }]
            )
          })
        ))

      it.effect("dies with DevnetAssertionError when an assertion fails", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const { errors } = yield* contracts(l1)
            const exit = yield* Effect.exit(
              Assert.revertWith(l1, l1.use(() => errors.contract.read.requireReason()), "other")
            )

            assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause))
            assert.instanceOf(Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined, DevnetAssertionError)
          })
        ))

      it.effect("passes on an effect's failure that is not a revert", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const failure = new DevnetError.DevnetError({
              module: "test",
              method: "call",
              reason: new DevnetError.Aborted({})
            })
            const error = yield* Effect.flip(Assert.revert(l1, Effect.fail(failure)))

            assert.strictEqual(error, failure)
          })
        ))
    }
  )
})

describe("Trace", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("traces, decodes and prints with the chain's registry", () =>
        isolated((l1) =>
          Effect.gen(function*() {
            const { errors } = yield* contracts(l1)
            const data = encodeFunctionData({ abi: errorsAbi, functionName: "bubble", args: [errors.address] })
            const trace = yield* Trace.call(l1, { request: { to: errors.address, data } })
            const failure = yield* Effect.flip(l1.use(() => errors.contract.read.custom([BigInt(3), BigInt(4)])))
            const decoded = yield* Trace.decodeRevert(l1, failure)
            const none = yield* Trace.decodeRevert(l1, new Error("not a revert"))

            assert.strictEqual(trace.label, "Errors")
            assert.include(Trace.format(trace, { gas: false }), "Errors::custom(1, 2)")
            assert.deepInclude(Option.getOrUndefined(decoded), {
              errorName: "Insufficient",
              args: [BigInt(3), BigInt(4)]
            })
            assert.isTrue(Option.isNone(none))
          })
        ))
    }
  )
})
