import { assert, describe, layer } from "@effect/vitest"
import {
  anyValue,
  balancesHaveChanged,
  DevnetAssertionError,
  emit,
  emitWithArgs,
  erc20AllowanceIs,
  erc20BalancesHaveChanged,
  revert,
  revertWith,
  revertWithCustomError,
  revertWithCustomErrorWithArgs
} from "devnet/assert"
import { use } from "devnet/effect/internal/chainUse"
import { deployArtifact, MultipleTransactionsInBlockError } from "devnet/viem"
import * as Effect from "effect/Effect"
import { type Client, encodeFunctionData, parseEther } from "viem"

import { counterAbi, counterBytecode } from "./fixtures/contracts/counter.ts"
import { errorsAbi, errorsBytecode } from "./fixtures/contracts/errors.ts"
import { feeTokenAbi, feeTokenBytecode } from "./fixtures/contracts/feeToken.ts"
import { isolated, TestChain } from "./viem/chain.test-utils.ts"

const failure = (promise: Promise<unknown>) =>
  promise.then(() => undefined, (error: unknown) => error as DevnetAssertionError)

const deployAll = (client: TestChain["Service"]["client"]) =>
  Effect.promise(async () => ({
    counter: await deployArtifact(client, {
      artifact: { abi: counterAbi, bytecode: counterBytecode },
      args: [BigInt(0)],
      label: "Counter"
    }),
    errors: await deployArtifact(client, { artifact: { abi: errorsAbi, bytecode: errorsBytecode }, label: "Errors" }),
    token: await deployArtifact(client, {
      artifact: { abi: feeTokenAbi, bytecode: feeTokenBytecode },
      label: "FeeToken"
    })
  }))

// Several transactions in one block: automine off, send, mine once, automine back on.
const inOneBlock = async (client: Client, send: () => Promise<ReadonlyArray<`0x${string}`>>) => {
  await client.request({ method: "evm_setAutomine" as never, params: [false] as never })
  try {
    const hashes = await send()
    await client.request({ method: "evm_mine" as never })
    return hashes
  } finally {
    await client.request({ method: "evm_setAutomine" as never, params: [true] as never })
  }
}

layer(TestChain.layer, { excludeTestServices: true })((it) => {
  describe("reverts", () => {
    it.effect("asserts reasons and custom errors, with predicates for arguments", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const { errors } = yield* deployAll(client)
          yield* Effect.promise(async () => {
            await revertWith(client, errors.contract.read.requireReason(), "Errors: nope")
            await revertWithCustomError(
              client,
              errors.contract.read.custom([BigInt(1), BigInt(2)]),
              errors,
              "Insufficient"
            )
            await revertWithCustomErrorWithArgs(
              client,
              () => errors.contract.read.custom([BigInt(1), BigInt(2)]),
              errors,
              "Insufficient",
              [BigInt(1), anyValue]
            )
            // Raised by the callee, decoded through the contract passed.
            await revertWithCustomError(
              client,
              errors.contract.simulate.bubble([errors.address]),
              errors,
              "Insufficient"
            )
          })
          const decoded = yield* Effect.promise(() => revert(client, errors.contract.read.panicDivide([BigInt(0)])))

          assert.deepInclude(decoded, { kind: "panic", code: BigInt(0x12) })
        })
      ))

    it.effect("fails with what it got, the arguments that differ, or a success", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const { counter, errors } = yield* deployAll(client)
          const wrongReason = yield* Effect.promise(() =>
            failure(revertWith(client, errors.contract.read.requireReason(), "other"))
          )
          const wrongArgs = yield* Effect.promise(() =>
            failure(
              revertWithCustomErrorWithArgs(
                client,
                errors.contract.read.custom([BigInt(1), BigInt(2)]),
                errors,
                "Insufficient",
                [
                  BigInt(1),
                  BigInt(3)
                ]
              )
            )
          )
          const succeeded = yield* Effect.promise(() => failure(revert(client, counter.contract.read.count())))

          assert.instanceOf(wrongReason, DevnetAssertionError)
          assert.strictEqual(
            wrongReason!.message,
            "revertWith: expected reason \"other\", got reason \"Errors: nope\""
          )
          assert.strictEqual(
            wrongArgs!.message.split("\n")[0],
            "revertWithCustomErrorWithArgs: expected Insufficient(1n, 3n), got Insufficient(1n, 2n)"
          )
          assert.strictEqual(succeeded!.message, "revert: expected a revert, but the call succeeded")
        })
      ))

    it.effect("reads the revert of a mined transaction from its trace", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const { errors } = yield* deployAll(client)
          // A fixed gas limit skips the estimate, so the transaction is mined and reverts.
          const hash = yield* use(client, (c) =>
            c.sendTransaction({
              to: errors.address,
              data: encodeFunctionData({ abi: errorsAbi, functionName: "custom", args: [BigInt(4), BigInt(5)] }),
              gas: BigInt(100_000)
            }))

          yield* Effect.promise(() =>
            revertWithCustomErrorWithArgs(client, Promise.resolve(hash), errors, "Insufficient", [BigInt(4), BigInt(5)])
          )
        })
      ))
  })

  describe("events", () => {
    it.effect("asserts an event by name and arguments, named or positional", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const { counter } = yield* deployAll(client)
          const failed = yield* Effect.promise(async () => {
            await emit(client, counter.contract.write.increment(), counter, "Incremented")
            await emitWithArgs(client, counter.contract.write.increment(), counter, "Incremented", { count: BigInt(2) })
            await emitWithArgs(client, counter.contract.write.increment(), counter, "Incremented", [
              anyValue,
              BigInt(3)
            ])
            return failure(
              emitWithArgs(client, counter.contract.write.increment(), counter, "Incremented", { count: BigInt(9) })
            )
          })

          assert.include(failed!.message, "expected Incremented with { count: 9n }, got { by: ")
        })
      ))
  })

  describe("balances", () => {
    it.effect("asserts ether changes with the fee added back, or included", () =>
      isolated(({ client, other }) =>
        Effect.gen(function*() {
          const sender = client.account.address
          const send = () => use(client, (c) => c.sendTransaction({ to: other, value: parseEther("1") }))
          const hash = yield* send()
          const receipt = yield* use(client, (c) => c.waitForTransactionReceipt({ hash }))
          const fee = receipt.gasUsed * receipt.effectiveGasPrice

          yield* Effect.promise(async () => {
            await balancesHaveChanged(client, hash, [
              { address: sender, amount: -parseEther("1") },
              { address: other, amount: parseEther("1") }
            ])
            await balancesHaveChanged(client, receipt, [{ address: sender, amount: -parseEther("1") - fee }], {
              includeFee: true
            })
          })
          const wrong = yield* Effect.promise(() =>
            failure(balancesHaveChanged(client, hash, [{ address: other, amount: parseEther("2") }]))
          )
          assert.include(wrong!.message, "changed by 1000000000000000000, expected 2000000000000000000")
        })
      ))

    it.effect("tells apart the changes of transactions mined in one block", () =>
      isolated(({ client, other }) =>
        Effect.gen(function*() {
          const hashes = yield* use(client, (c) =>
            inOneBlock(c, async () => [
              await c.sendTransaction({ to: other, value: BigInt(1) }),
              await c.sendTransaction({ to: other, value: BigInt(2) }),
              await c.sendTransaction({ to: other, value: BigInt(3) })
            ]))
          const blocks = yield* use(client, (c) => Promise.all(hashes.map((hash) => c.getTransactionReceipt({ hash }))))

          assert.strictEqual(new Set(blocks.map((receipt) => receipt.blockNumber)).size, 1)
          yield* Effect.promise(async () => {
            await balancesHaveChanged(client, hashes[0]!, [{ address: other, amount: BigInt(1) }])
            await balancesHaveChanged(client, hashes[1]!, [{ address: other, amount: BigInt(2) }])
            await balancesHaveChanged(client, hashes[2]!, [{ address: other, amount: BigInt(3) }])
          })
        })
      ))

    it.effect("asserts ERC-20 changes with real balances, and refuses a shared block", () =>
      isolated(({ client, other }) =>
        Effect.gen(function*() {
          const { token } = yield* deployAll(client)
          const sender = client.account.address
          yield* use(client, async () => {
            await token.contract.write.mint([sender, BigInt(1_000)])
            await token.contract.write.approve([other, BigInt(500)])
          })
          // The token keeps 1%: the receiver gets 99 of 100.
          yield* Effect.promise(() =>
            erc20BalancesHaveChanged(client, token.contract.write.transfer([other, BigInt(100)]), token, [
              { address: sender, amount: BigInt(-100) },
              { address: other, amount: BigInt(99) }
            ])
          )
          yield* Effect.promise(() => erc20AllowanceIs(client, token, sender, other, BigInt(500)))
          const [first] = yield* use(client, (c) =>
            inOneBlock(c, async () => [
              await token.contract.write.transfer([other, BigInt(1)]),
              await token.contract.write.transfer([other, BigInt(1)])
            ]))
          const shared = yield* Effect.promise(() =>
            erc20BalancesHaveChanged(client, first!, token, [{ address: other, amount: BigInt(1) }]).then(
              () => undefined,
              (error: unknown) => error
            )
          )

          assert.instanceOf(shared, MultipleTransactionsInBlockError)
        })
      ))
  })
})
