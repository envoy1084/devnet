import { assert, describe, it } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Platform from "devnet/effect/Platform"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

class Local extends Devnet.make("platform").add({ l1: Chain.ethereum() }) {}

describe("Platform", () => {
  it.effect("gives Devnet.layer everything it needs on Node", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Local, "l1")
      const chainId = yield* l1.use((client) => client.getChainId())

      assert.strictEqual(chainId, 31337)
      assert.isFalse(Platform.needsDocker(Local))
    }).pipe(Effect.provide(Devnet.layer(Local).pipe(Layer.provide(Platform.layerFor(Local))))))
})
