import { assert, describe, layer } from "@effect/vitest"
import { use } from "devnet/effect/internal/chainUse"
import * as Verbs from "devnet/effect/internal/chainVerbs"
import { DevnetActionError, TransactionRevertedError } from "devnet/viem"
import * as Effect from "effect/Effect"
import { encodeFunctionData, getAddress } from "viem"

import { innerAbi, outerAbi } from "../fixtures/contracts/revert.ts"
import { isolated, TestChain } from "./chain.test-utils.ts"

// A reverting transaction fails viem's gas estimate before it is sent, so these pass `gas`.
const gas = BigInt(200_000)

const callOuter = <const F extends "callDeny" | "callFail" | "callOverflow" | "succeed">(
  functionName: F,
  args: F extends "callDeny" | "callOverflow" ? readonly [bigint]
    : F extends "callFail" ? readonly [string]
    : readonly []
) => encodeFunctionData({ abi: outerAbi, functionName, args } as never)

layer(TestChain.layer, { excludeTestServices: true })((it) => {
  describe("send", () => {
    it.effect("returns the receipt from one sync request, without polling", () =>
      isolated(({ client, other }) =>
        Effect.gen(function*() {
          const log = client.transport.devnet.rpcLog
          const before = log.tail(1)[0]?.id ?? 0
          const { hash, receipt } = yield* Verbs.send(client, { to: other, value: BigInt(1) })
          const sent = log.entries().filter((entry) => entry.id > before).map((entry) => entry.method)

          assert.strictEqual(receipt.status, "success")
          assert.strictEqual(receipt.transactionHash, hash)
          assert.include(sent, "eth_sendRawTransactionSync")
          assert.notInclude(sent, "eth_getTransactionReceipt")
        })
      ))

    it.effect("a revert names the deepest failing call, decoded with the registry", () =>
      isolated(({ client, outer }) =>
        Effect.gen(function*() {
          const inner = yield* use(client, (c) =>
            c.readContract({ address: outer, abi: outerAbi, functionName: "inner" }))
          const registry = client.transport.devnet.registry
          registry.register({ address: inner, abi: innerAbi, label: "Inner" })
          const error = yield* Effect.flip(
            Verbs.send(client, { to: outer, data: callOuter("callDeny", [BigInt(7)]), gas })
          ).pipe(Effect.ensuring(Effect.sync(() =>
            registry.label({ address: inner, label: "Inner" })
          )))

          assert.strictEqual(error.reason._tag, "ContractReverted")
          if (error.reason._tag !== "ContractReverted") return
          assert.strictEqual(error.reason.label, "Inner")
          assert.strictEqual(error.reason.functionName, "deny")
          assert.strictEqual(error.reason.errorName, "Denied")
          assert.deepStrictEqual(error.reason.args, [getAddress(outer), BigInt(7)])
          assert.strictEqual(error.message, `[l1] Inner.deny reverted: Denied(${getAddress(outer)}, 7)`)
          assert.isTrue(error.cause instanceof TransactionRevertedError)
          assert.strictEqual((error.cause as TransactionRevertedError).frame?.depth, 1)
          assert.strictEqual((error.cause as TransactionRevertedError).receipt.status, "reverted")
        })
      ))

    it.effect("Error(string) and panics decode without a registered ABI", () =>
      isolated(({ client, outer }) =>
        Effect.gen(function*() {
          const failed = yield* Effect.flip(
            Verbs.send(client, { to: outer, data: callOuter("callFail", ["nope"]), gas })
          )
          const overflowed = yield* Effect.flip(
            Verbs.send(client, { to: outer, data: callOuter("callOverflow", [BigInt(1)]), gas })
          )

          assert.strictEqual(failed.reason._tag, "ContractReverted")
          assert.strictEqual(overflowed.reason._tag, "ContractReverted")
          if (failed.reason._tag !== "ContractReverted" || overflowed.reason._tag !== "ContractReverted") return
          assert.strictEqual(failed.reason.errorName, "Error")
          assert.strictEqual(failed.reason.reason, "nope")
          assert.strictEqual(overflowed.reason.errorName, "Panic")
          assert.deepStrictEqual(overflowed.reason.args, [BigInt(0x11)])
          assert.strictEqual(overflowed.reason.reason, "arithmetic underflow or overflow")
        })
      ))

    describe("in manual mining mode", () => {
      const manualMining = (client: TestChain["Service"]["client"]) =>
        Effect.acquireRelease(
          use(client, (c) => c.setAutomine(false)),
          () => use(client, (c) => c.setAutomine(true)).pipe(Effect.orDie)
        )

      it.effect("mine: now mines a block for the transaction", () =>
        isolated(({ client, other }) =>
          Effect.gen(function*() {
            yield* manualMining(client)
            const before = yield* use(client, (c) => c.getBlockNumber())
            const { receipt } = yield* Verbs.send(client, { to: other, value: BigInt(1), mine: "now" })

            assert.strictEqual(receipt.status, "success")
            assert.strictEqual(receipt.blockNumber, before + BigInt(1))
          }).pipe(Effect.scoped)
        ))

      it.effect("the default waits for the timeout, then says the chain is not mining", () =>
        isolated(({ client, other }) =>
          Effect.gen(function*() {
            yield* manualMining(client)
            const error = yield* Effect.flip(Verbs.send(client, { to: other, value: BigInt(1), timeout: 200 }))

            assert.strictEqual(error.reason._tag, "ViemFailed")
            assert.isTrue(error.cause instanceof DevnetActionError)
            assert.strictEqual((error.cause as DevnetActionError).kind, "NotMined")
            assert.include(error.message, "manual mining mode")
          }).pipe(Effect.scoped)
        ))
    })
  })
})
