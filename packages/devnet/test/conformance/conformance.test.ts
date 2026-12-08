import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Sidecar from "devnet/effect/Sidecar"
import { aa } from "devnet/modules/aa"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import { anvilServices } from "../anvil.test-utils.ts"
import { bundlerOf, expected, kinds, run, scenarios } from "./scenarios.ts"

const services = Layer.provideMerge(Sidecar.layerProcess, anvilServices)

for (const [index, kind] of kinds.entries()) {
  class Local extends Devnet.make(`conformance-${kind}`).add({ l1: Chain.ethereum() }).enable(
    aa({
      chains: ["l1"],
      entryPoints: ["0.6", "0.7", "0.8", "0.9"],
      accounts: ["simple", "simple7702", "kernel@3.3", "safe@1.4.1"],
      bundler: bundlerOf(kind)
    })
  ) {}
  const local = Local
  describe(`bundler conformance: ${kind}`, () => {
    layer(Layer.provideMerge(Devnet.layer(local), services), { timeout: "120 seconds", excludeTestServices: true })(
      (it) => {
        for (const [position, name] of Object.keys(scenarios).entries()) {
          const want = expected[name]?.[kind] ?? "included"
          it.effect(`${name}: ${want}`, () =>
            Effect.map(
              run(local, name, 0xc000 + index * 0x100 + position),
              (outcome) => assert.strictEqual(outcome, want)
            ))
        }
      }
    )
  })
}
