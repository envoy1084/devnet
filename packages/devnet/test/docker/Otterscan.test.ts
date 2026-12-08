import { assert, describe, layer } from "@effect/vitest"
import * as Container from "devnet/effect/Container"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import { anvilServices, startAnvil } from "../anvil.test-utils.ts"
import { dockerServices } from "./docker.test-utils.ts"

const services = Layer.merge(dockerServices, anvilServices)

describe("Otterscan", () => {
  layer(services, { timeout: "120 seconds", excludeTestServices: true })((it) => {
    it.effect("serves the explorer, configured with the chain's URL", () =>
      Effect.gen(function*() {
        const anvil = yield* startAnvil()
        const explorer = yield* Container.run(Container.otterscan({ rpcUrl: anvil.rpcUrl }))
        const page = yield* Effect.promise(() => fetch(explorer.ports.http.url).then((response) => response.status))
        const config = yield* Effect.promise(() =>
          fetch(new URL("/config.json", explorer.ports.http.url)).then((response) => response.json())
        )
        assert.strictEqual(page, 200)
        assert.deepStrictEqual(config, { erigonURL: anvil.rpcUrl })
      }))
  })
})
