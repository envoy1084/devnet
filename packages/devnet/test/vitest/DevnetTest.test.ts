import { assert } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import { parseEther } from "viem"

class Local extends Devnet.make("devnet-test").add({ l1: Chain.ethereum() }) {}

const holder = "0x0000000000000000000000000000000000001ee7"
const seen: Array<string> = []

DevnetTest.layer(Local)("DevnetTest", (it) => {
  it.effect("starts the devnet in the worker without TestClock in the way", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Local, "l1")
      const block = yield* l1.use((client) => client.getBlockNumber())

      assert.strictEqual(block, BigInt(0))
    }))

  it.layer(DevnetTest.isolated(Local), { buildPerTest: true })((it) => {
    it.effect("writes in one test", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Local, "l1")
        const account = yield* DevnetTest.TestAccount
        yield* l1.setBalance({ address: holder, value: parseEther("1") })
        seen.push(account.address)

        assert.strictEqual(
          yield* l1.use((client) => client.getBalance({ address: account.address })),
          parseEther("100")
        )
      }))

    it.effect("and the next test starts clean, with another account", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Local, "l1")
        const account = yield* DevnetTest.TestAccount
        seen.push(account.address)

        assert.strictEqual(yield* l1.use((client) => client.getBalance({ address: holder })), BigInt(0))
        assert.notStrictEqual(seen[0], seen[1])
      }))
  })

  it.effect("annotates a failing effect with the devnet report", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Local, "l1")
      const messages: Array<string> = []
      const context = { task: { id: "fake" }, annotate: async (message: string) => void messages.push(message) }
      const exit = yield* Effect.exit(
        DevnetTest.annotateOnFailure(Local, context)(
          Effect.andThen(l1.use((client) => client.getBlockNumber()), Effect.fail("boom"))
        )
      )
      const passed = yield* Effect.exit(DevnetTest.annotateOnFailure(Local, context)(Effect.succeed(1)))

      assert.isTrue(Exit.isFailure(exit))
      assert.isTrue(Exit.isSuccess(passed))
      assert.lengthOf(messages, 1)
      assert.include(messages[0], "rpc (l1):")
      assert.include(messages[0], "eth_blockNumber")
    }))
})

DevnetTest.layer(Local, { isolate: true })("DevnetTest with isolate", (it) => {
  it.effect("writes in one test", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Local, "l1")
      const account = yield* DevnetTest.TestAccount
      yield* l1.setBalance({ address: holder, value: parseEther("1") })

      assert.strictEqual(
        yield* l1.use((client) => client.getBalance({ address: account.address })),
        parseEther("100")
      )
    }))

  it.effect("and the next test starts clean", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Local, "l1")

      assert.strictEqual(yield* l1.use((client) => client.getBalance({ address: holder })), BigInt(0))
    }))
})
