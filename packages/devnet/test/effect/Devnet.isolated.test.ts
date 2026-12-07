import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import { parseEther } from "viem"

import { anvilServices } from "../anvil.test-utils.ts"

const keyless = "0x000000000000000000000000000000000000dEaD"

class Shared extends Devnet.make("isolation").add({ l1: Chain.ethereum() }) {}

const balanceOf = (chain: Chain.Handle) => chain.use((client) => client.getBalance({ address: keyless }))
const instanceOf = (chain: Chain.Handle) =>
  Effect.map(chain.use((client) => client.devnet.metadata()), (metadata) => metadata.instanceId)

describe("Devnet.layerIsolated", () => {
  layer(Layer.provideMerge(Devnet.layer(Shared), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("gives a private devnet whose changes and the shared one's do not mix", () =>
        Effect.gen(function*() {
          const shared = yield* Devnet.chain(Shared, "l1")
          const manifest = yield* Devnet.describe(Shared)
          yield* shared.setBalance({ address: keyless, value: parseEther("1") })

          const isolated = yield* Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Shared, "l1")
            const before = yield* balanceOf(l1)
            yield* l1.setBalance({ address: keyless, value: parseEther("7") })
            return { rpcUrl: l1.rpcUrl, instanceId: yield* instanceOf(l1), before }
          }).pipe(Effect.provide(Devnet.layerIsolated(Shared, manifest)))

          assert.notStrictEqual(isolated.rpcUrl, shared.rpcUrl)
          assert.notStrictEqual(isolated.instanceId, yield* instanceOf(shared))
          assert.strictEqual(isolated.before, BigInt(0))
          assert.strictEqual(yield* balanceOf(shared), parseEther("1"))
          assert.strictEqual((yield* shared.status)._tag, "Running")
        }))

      it.effect("a manifest from another declaration is a defect", () =>
        Effect.gen(function*() {
          const manifest = yield* Devnet.describe(Shared)
          class Other extends Devnet.make("isolation").add({ l1: Chain.ethereum({ hardfork: "cancun" }) }) {}
          const exit = yield* Effect.exit(Effect.scoped(Layer.build(Devnet.layerIsolated(Other, manifest))))

          assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause))
        }))
    }
  )
})
