import { assert, describe, layer } from "@effect/vitest"
import { use } from "devnet/effect/internal/chainUse"
import * as Verbs from "devnet/effect/internal/chainVerbs"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import { parseEther } from "viem"

import { tokenAbi } from "../../fixtures/contracts/token.ts"
import { isolated, TestChain } from "../../viem/chain.test-utils.ts"

layer(TestChain.layer, { excludeTestServices: true })((it) => {
  describe("use", () => {
    it.effect("a revert fails with ContractReverted, decoded from the ABI", () =>
      isolated(({ client, other, token }) =>
        Effect.gen(function*() {
          const error = yield* Effect.flip(use(client, (c) =>
            c.simulateContract({
              address: token,
              abi: tokenAbi,
              functionName: "transfer",
              args: [other, BigInt(5)]
            }), "transfer"))

          assert.strictEqual(error.module, "Chain")
          assert.strictEqual(error.method, "transfer")
          assert.strictEqual(error.chain, "l1")
          assert.strictEqual(error.reason._tag, "ContractReverted")
          if (error.reason._tag !== "ContractReverted") return
          assert.strictEqual(error.reason.errorName, "InsufficientBalance")
          assert.strictEqual(error.reason.functionName, "transfer")
          assert.deepStrictEqual(error.reason.args, [client.account.address, BigInt(0), BigInt(5)])
          assert.include(error.message, "transfer reverted: InsufficientBalance(")
        })
      ))

    it.effect("a transaction the sender cannot pay for fails with TransactionRejected", () =>
      isolated(({ client, other }) =>
        Effect.gen(function*() {
          yield* Verbs.setBalance(client, { address: client.account.address, value: parseEther("1") })
          const error = yield* Effect.flip(use(client, (c) => c.sendTransaction({ to: other, value: parseEther("2") })))

          assert.strictEqual(error.reason._tag, "TransactionRejected")
          if (error.reason._tag !== "TransactionRejected") return
          assert.strictEqual(error.reason.kind, "InsufficientFunds")
        })
      ))

    it.effect("a node error fails with RpcFailed and its code", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const error = yield* Effect.flip(use(client, (c) => c.request({ method: "devnet_noSuchMethod" as never })))

          assert.strictEqual(error.reason._tag, "RpcFailed")
          if (error.reason._tag !== "RpcFailed") return
          assert.strictEqual(error.reason.code, -32601)
        })
      ))

    it.effect("a throw that is not a viem error is a defect", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const exit = yield* Effect.exit(use(client, () => Promise.reject(new TypeError("bug in the test"))))

          assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause))
        })
      ))
  })

  describe("verbs", () => {
    it.effect("mine mines the given number of blocks", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const before = yield* use(client, (c) => c.getBlockNumber())
          yield* Verbs.mine(client, { blocks: 3 })
          const after = yield* use(client, (c) => c.getBlockNumber())

          assert.strictEqual(after, before + BigInt(3))
        })
      ))

    it.effect("setBalance and dealErc20 set balances", () =>
      isolated(({ client, other, token }) =>
        Effect.gen(function*() {
          yield* Verbs.setBalance(client, { address: other, value: BigInt(42) })
          yield* Verbs.dealErc20(client, { token, to: other, amount: BigInt(9) })
          const balance = yield* use(client, (c) => c.getBalance({ address: other }))
          const tokens = yield* use(client, (c) =>
            c.readContract({ address: token, abi: tokenAbi, functionName: "balanceOf", args: [other] }))

          assert.strictEqual(balance, BigInt(42))
          assert.strictEqual(tokens, BigInt(9))
        })
      ))
  })
})
