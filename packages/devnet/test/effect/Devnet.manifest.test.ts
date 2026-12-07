import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Sidecar from "devnet/effect/Sidecar"
import * as Source from "devnet/effect/Source"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { parseEther } from "viem"

import { anvilServices, startAnvil } from "../anvil.test-utils.ts"
import { sidecar } from "../fixtures/sidecarModule.fixture.ts"
import { status } from "../http.test-utils.ts"

const services = Layer.provideMerge(Sidecar.layerProcess, anvilServices)
const keyless = "0x000000000000000000000000000000000000dEaD"
const secret = "SECRETKEY0123456789"

// A local anvil serves as the fork's upstream; its URL carries a fake API key (anvil only serves "/", so it is in
// the query) that must not reach the manifest.
class Upstream extends Context.Service<Upstream, { readonly rpcUrl: string }>()("test/Upstream") {}
const UpstreamLive = Layer.effect(
  Upstream,
  Effect.map(startAnvil({ chain: "upstream" }), (anvil) => ({ rpcUrl: anvil.rpcUrl }))
)

const declare = (upstream: string, hardfork = "prague") =>
  Devnet.make("shared")
    .add({
      l1: Chain.ethereum({ hardfork }),
      op: Chain.opStack({ parent: "l1" }),
      main: Chain.ethereum({ source: Source.fork({ url: `${upstream}/?apikey=${secret}` }) })
    })
    .enable(sidecar({ chains: ["op"] }))

class Shared extends Context.Service<Shared, ReturnType<typeof declare>>()("test/Shared") {}

const SharedLive = Layer.unwrap(Effect.gen(function*() {
  const { rpcUrl } = yield* Upstream
  const declaration = declare(rpcUrl)
  return Layer.merge(Devnet.layer(declaration), Layer.succeed(Shared, declaration))
})).pipe(Layer.provideMerge(UpstreamLive), Layer.provideMerge(services))

describe("Devnet manifests", () => {
  layer(SharedLive, { timeout: "60 seconds", excludeTestServices: true })((it) => {
    it.effect("describe gives a JSON- and clone-safe manifest without fork URLs", () =>
      Effect.gen(function*() {
        const declaration = yield* Shared
        const manifest = yield* Devnet.describe(declaration)
        const json = JSON.stringify(manifest)
        const decoded = yield* Schema.decodeUnknownEffect(Devnet.Manifest)(JSON.parse(json))

        assert.deepStrictEqual(structuredClone(manifest), manifest)
        assert.deepStrictEqual(decoded, manifest)
        assert.strictEqual(manifest.fingerprint, Devnet.fingerprint(declaration))
        assert.deepStrictEqual(Object.keys(manifest.chains), ["l1", "op", "main"])
        assert.strictEqual(manifest.chains["op"]!.parent, "l1")
        assert.isString(manifest.chains["op"]!.modules["sidecar"]!["url"])
        assert.notInclude(json, secret)
        assert.notInclude(json, "apikey")
      }).pipe(Effect.orDie))

    it.effect("a worker attaches through the manifest and sees the same chains", () =>
      Effect.gen(function*() {
        const declaration = yield* Shared
        const manifest = yield* Devnet.describe(declaration)
        const shared = yield* Devnet.chain(declaration, "l1")
        yield* shared.setBalance({ address: keyless, value: parseEther("3") })

        yield* Effect.gen(function*() {
          const l1 = yield* Devnet.chain(declaration, "l1")
          const op = yield* Devnet.chain(declaration, "op")
          const balance = yield* l1.use((client) => client.getBalance({ address: keyless }))
          const restart = yield* Effect.flip(l1.restart)

          assert.strictEqual(balance, parseEther("3"))
          assert.strictEqual((yield* l1.status)._tag, "Attached")
          assert.strictEqual(restart.reason._tag, "Unsupported")
          assert.strictEqual(op.sidecar.url, manifest.chains["op"]!.modules["sidecar"]!["url"])
          assert.strictEqual(yield* status(op.sidecar.url, "/health"), 200)
          assert.strictEqual(l1.client.account?.address, shared.accounts[0]!.address)
        }).pipe(Effect.provide(Devnet.layerAttach(declaration, manifest)))

        assert.strictEqual((yield* shared.status)._tag, "Running")
      }))

    it.effect("a manifest whose node was replaced fails to attach with ReadinessFailed", () =>
      Effect.gen(function*() {
        const declaration = yield* Shared
        const manifest = yield* Devnet.describe(declaration)
        const edited = {
          ...manifest,
          chains: { ...manifest.chains, l1: { ...manifest.chains["l1"]!, instanceId: `0x${"00".repeat(32)}` } }
        }
        const error = yield* Effect.flip(Effect.scoped(Layer.build(Devnet.layerAttach(declaration, edited))))

        assert.strictEqual(error.reason._tag, "ReadinessFailed")
        assert.strictEqual(error.chain, "l1")
      }))

    it.effect("a manifest from another declaration is a defect", () =>
      Effect.gen(function*() {
        const manifest = yield* Devnet.describe(yield* Shared)
        const { rpcUrl } = yield* Upstream
        const exit = yield* Effect.exit(
          Effect.scoped(Layer.build(Devnet.layerAttach(declare(rpcUrl, "cancun"), manifest)))
        )

        assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause))
        assert.include(String(Exit.isFailure(exit) ? Cause.squash(exit.cause) : ""), "different declaration")
      }))
  })
})
