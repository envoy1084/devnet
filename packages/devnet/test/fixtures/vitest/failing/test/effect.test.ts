import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import { Effect } from "effect"

import Fixture from "../../devnet.ts"

DevnetTest.layer(Fixture)("effect", (it) => {
  // The expiry is the behaviour under test: a timed-out effect gets the report too.
  // oxlint-disable-next-line landmines/no-flake-masking
  it.effect("times out in an effect", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Fixture, "l1")
      yield* l1.use((client) => client.getBlockNumber())
      return yield* Effect.never
    }), 200)
})
