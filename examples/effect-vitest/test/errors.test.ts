// test/errors.test.ts
import { assert } from "@effect/vitest"
import { ChainClock, Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import { Effect } from "effect"
import { encodeFunctionData } from "viem"

import { TimeLock } from "../src/contracts.ts"
import Local from "./devnet.ts"

DevnetTest.layer(Local)("errors", (it) => {
  it.layer(DevnetTest.isolated(Local), { buildPerTest: true })((it) => {
    // #region catchTag
    it.effect("a revert is a DevnetError with a ContractReverted reason", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Local, "l1")
        const unlockAt = (yield* ChainClock.now(Local)) + 86_400n
        const timeLock = yield* l1.deploy({ artifact: TimeLock, args: [unlockAt] })
        const check = encodeFunctionData({ abi: TimeLock.abi, functionName: "check" })

        const reason = yield* l1.send({ to: timeLock.address, data: check }).pipe(
          Effect.flatMap(() => Effect.die("check() should revert before the unlock time")),
          // Handle the reason this test expects; any other DevnetError fails the test.
          Effect.catchTag("DevnetError", (error) =>
            error.reason._tag === "ContractReverted" ? Effect.succeed(error.reason) : Effect.fail(error))
        )

        assert.include(reason.message, "reverted")
      }))
    // #endregion
  })
})
