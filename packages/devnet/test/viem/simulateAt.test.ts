import { assert, describe, layer } from "@effect/vitest"
import { use } from "devnet/effect/internal/chainUse"
import { simulateAt } from "devnet/viem"
import * as Effect from "effect/Effect"
import { encodeAbiParameters, keccak256, numberToHex, pad } from "viem"

import { timeLockAbi, timeLockBytecode } from "../fixtures/contracts/timeLock.ts"
import { tokenAbi } from "../fixtures/contracts/token.ts"
import { isolated, TestChain } from "./chain.test-utils.ts"

layer(TestChain.layer, { excludeTestServices: true })((it) => {
  describe("simulateAt", () => {
    it.effect("runs calls at a future time without mining or changing anything", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const head = yield* use(client, (c) => c.getBlock())
          const unlockAt = head.timestamp + BigInt(3600)
          const lock = yield* use(client, async (c) =>
            (await c.waitForTransactionReceipt({
              hash: await c.deployContract({ abi: timeLockAbi, bytecode: timeLockBytecode, args: [unlockAt] })
            })).contractAddress!)
          const deployed = yield* use(client, (c) => c.getBlock())
          const call = { to: lock, abi: timeLockAbi, functionName: "check" } as const

          const [now] = yield* use(client, (c) => simulateAt(c, { calls: [call] }))
          const tooEarly = yield* Effect.flip(
            use(client, (c) => simulateAt(c, { at: deployed.timestamp, calls: [call] }))
          )
          const [later] = yield* use(client, (c) => simulateAt(c, { advance: BigInt(3600), calls: [call] }))
          const after = yield* use(client, (c) => c.getBlock())

          assert.strictEqual(tooEarly.reason._tag, "ViemFailed")
          assert.strictEqual(now!.status, "failure")
          assert.include(String(now!.error), "Locked")
          assert.strictEqual(later!.status, "success")
          assert.strictEqual(later!.result, deployed.timestamp + BigInt(3600))
          assert.strictEqual(after.number, deployed.number)
          assert.strictEqual(after.timestamp, deployed.timestamp)
        })
      ))

    it.effect("applies state overrides to the simulated block only", () =>
      isolated(({ client, other, token }) =>
        Effect.gen(function*() {
          const slot = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [other, BigInt(0)]))
          const call = { to: token, abi: tokenAbi, functionName: "balanceOf", args: [other] } as const
          const [overridden] = yield* use(client, (c) =>
            simulateAt(c, {
              calls: [call],
              stateOverrides: [{ address: token, stateDiff: [{ slot, value: pad(numberToHex(42)) }] }]
            }))
          const actual = yield* use(client, (c) =>
            c.readContract({ address: token, abi: tokenAbi, functionName: "balanceOf", args: [other] }))

          assert.strictEqual(overridden!.result, BigInt(42))
          assert.strictEqual(actual, BigInt(0))
        })
      ))
  })
})
