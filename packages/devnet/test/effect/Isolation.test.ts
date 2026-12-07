import { assert, describe, it } from "@effect/vitest"
import * as Isolation from "devnet/effect/Isolation"
import * as Effect from "effect/Effect"
import * as PubSub from "effect/PubSub"

const participant = (identifier: string, kind: Isolation.Participant["kind"]): Isolation.Participant => ({
  identifier,
  kind,
  chains: [],
  snapshot: Effect.succeed(identifier),
  revert: () => Effect.void
})

describe("Isolation", () => {
  describe("make", () => {
    it.effect("lists chains first, each group in registration order", () =>
      Effect.gen(function*() {
        const registry = yield* Isolation.make
        for (
          const [identifier, kind] of [
            ["bundler/app", "bundler"],
            ["chain/l1", "chain"],
            ["module/app/feeds", "module"],
            ["chain/app", "chain"]
          ] as const
        ) yield* registry.register(participant(identifier, kind))

        const order = (yield* registry.participants).map((p) => p.identifier)

        assert.deepStrictEqual(order, ["chain/l1", "chain/app", "bundler/app", "module/app/feeds"])
      }).pipe(Effect.scoped))

    it.effect("unregisters a participant when its scope closes", () =>
      Effect.gen(function*() {
        const registry = yield* Isolation.make
        yield* registry.register(participant("chain/l1", "chain"))
        yield* Effect.scoped(registry.register(participant("relayer", "relayer")))

        const order = (yield* registry.participants).map((p) => p.identifier)

        assert.deepStrictEqual(order, ["chain/l1"])
      }).pipe(Effect.scoped))

    it.effect("delivers every invalidation published after subscribing", () =>
      Effect.gen(function*() {
        const registry = yield* Isolation.make
        const subscription = yield* registry.subscribe
        yield* registry.invalidate({ chain: "l1", cause: "restart" })
        yield* registry.invalidate({ chain: undefined, cause: "manual" })

        assert.deepStrictEqual(yield* PubSub.take(subscription), { chain: "l1", cause: "restart" })
        assert.deepStrictEqual(yield* PubSub.take(subscription), { chain: undefined, cause: "manual" })
      }).pipe(Effect.scoped))
  })
})
