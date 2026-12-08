import { Devnet, Snapshot } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import { Effect } from "effect"
import { inject } from "vitest"

import Fixture from "../../devnet.ts"
import { holder, write } from "../../write.ts"

DevnetTest.layer(Fixture)("effect fixture", (it) => {
  it.layer(DevnetTest.isolated(Fixture), { buildPerTest: true })((it) => {
    it.effect("writes", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Fixture, "l1")
        yield* l1.setBalance({ address: holder, value: 3n })
        write({
          test: "effect-writes",
          rpcUrl: l1.rpcUrl,
          slotUrl: inject("devnet:descriptor").slots[0]!.manifest.chains.l1!.rpcUrl
        })
      }))

    it.effect("reads", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Fixture, "l1")
        write({ test: "effect-reads", holder: yield* l1.use((client) => client.getBalance({ address: holder })) })
      }))

    it.effect("snapshots, reverts and resets through the slot", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Fixture, "l1")
        const balance = l1.use((client) => client.getBalance({ address: holder }))
        const snapshot = yield* Snapshot.take(Fixture)
        yield* l1.setBalance({ address: holder, value: 4n })
        const later = yield* Snapshot.take(Fixture)
        yield* Snapshot.revert(Fixture, snapshot)
        const reverted = yield* balance
        const dropped = yield* Effect.flip(Snapshot.revert(Fixture, later))
        yield* l1.setBalance({ address: holder, value: 5n })
        yield* Snapshot.reset(Fixture)
        write({ test: "effect-snapshots", reverted, dropped: dropped.reason._tag, reset: yield* balance })
      }))

    it.effect("fails", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Fixture, "l1")
        yield* l1.use((client) => client.getBlockNumber())
        return yield* Effect.fail(new Error("effect failure"))
      }))
  })
})
