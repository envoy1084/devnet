import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Container from "devnet/effect/Container"
import * as Devnet from "devnet/effect/Devnet"
import * as Docker from "devnet/effect/Docker"
import * as Sidecar from "devnet/effect/Sidecar"
import { aa, entryPointAddresses, rundler } from "devnet/modules/aa"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { privateKeyToAccount } from "viem/accounts"

import { anvilServices } from "../anvil.test-utils.ts"
import { dockerServices } from "./docker.test-utils.ts"

class WithRundlerImage extends Devnet.make("rundler-image").add({ l1: Chain.ethereum() }).enable(
  aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"], bundler: rundler({ runtime: "docker" }) })
) {}

const services = Container.layerSidecar().pipe(
  Layer.provide(Sidecar.layerProcess),
  Layer.provideMerge(Layer.merge(dockerServices, anvilServices))
)

describe("Rundler image", () => {
  layer(Layer.provideMerge(Devnet.layer(WithRundlerImage), services), {
    timeout: "180 seconds",
    excludeTestServices: true
  })((it) => {
    it.effect("bundles against a chain on the host from a container", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(WithRundlerImage, "l1")
        const docker = yield* Docker.Docker
        const running = yield* docker.listContainers({ "devnet.source": "rundler-0.7" })
        assert.lengthOf(running, 1)
        assert.strictEqual(running[0]!.Image, Container.rundlerImage)

        const supported = yield* l1.use(() => l1.aa.bundler!.client().request({ method: "eth_supportedEntryPoints" }))
        assert.deepStrictEqual(
          (supported as ReadonlyArray<string>).map((address) => address.toLowerCase()),
          [entryPointAddresses["0.7"].toLowerCase()]
        )

        const account = yield* l1.aa.accounts.simple({ owner: privateKeyToAccount(`0x${"7a3".padStart(64, "0")}`) })
        const result = yield* l1.aa.sendUserOperation({
          account,
          calls: [{ to: "0x00000000000000000000000000000000000000ab", value: 0n }],
          sponsor: true
        })
        assert.isTrue(result.receipt.success)
      }))
  })
})
