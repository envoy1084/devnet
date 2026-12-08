import { Devnet, Snapshot } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import { Effect } from "effect"

import Fixture from "../../devnet.ts"
import { holder, write } from "../../write.ts"

DevnetTest.layer(Fixture)("effect on a running devnet", (it) => {
  it.layer(DevnetTest.isolated(Fixture), { buildPerTest: true })((it) => {
    it.effect("snapshots the chains", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Fixture, "l1")
        const snapshot = yield* Snapshot.take(Fixture)
        yield* l1.setBalance({ address: holder, value: 8n })
        yield* Snapshot.revert(Fixture, snapshot)
        const reverted = yield* l1.use((client) => client.getBalance({ address: holder }))
        yield* l1.setBalance({ address: holder, value: 9n })
        write({ test: "effect", reverted })
      }))

    it.effect("starts clean", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Fixture, "l1")
        write({ test: "effect-clean", holder: yield* l1.use((client) => client.getBalance({ address: holder })) })
      }))
  })
})
