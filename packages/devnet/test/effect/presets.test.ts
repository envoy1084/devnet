import { assert, describe, it, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Family from "devnet/effect/Family"
import * as Source from "devnet/effect/Source"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import { anvilServices } from "../anvil.test-utils.ts"

const { presets } = Family

class Presets extends Devnet.make("presets").add({
  l1: Chain.ethereum(),
  unichain: Chain.preset(presets.unichain, { parent: "l1" }),
  ink: Chain.preset(presets.ink, { parent: "l1" }),
  worldchain: Chain.preset(presets.worldchain, { parent: "l1" }),
  mantle: Chain.preset(presets.mantle, { parent: "l1" }),
  linea: Chain.preset(presets.linea),
  scroll: Chain.preset(presets.scroll),
  bnb: Chain.preset(presets.bnb),
  polygon: Chain.preset(presets.polygon),
  avalanche: Chain.preset(presets.avalanche)
}) {}

const started = ["unichain", "ink", "worldchain", "mantle", "linea", "scroll", "bnb", "polygon", "avalanche"] as const
const opPresets = ["unichain", "ink", "worldchain", "mantle"] as const

const nodeHardfork = (chain: Chain.Handle<string, any>) =>
  Effect.map(
    chain.use((client) => client.request({ method: "anvil_nodeInfo" as never })),
    (info) => (info as { readonly hardFork: string }).hardFork.toLowerCase()
  )

describe("presets", () => {
  it("take their chain id from their viem chain, and carry their caveats into the declaration", () => {
    for (const preset of Object.values(presets)) assert.strictEqual(preset.chainId, preset.viemChain.id)
    const declaration = Chain.preset(presets.mantle, { parent: "l1" })

    assert.include(declaration.caveats.map((caveat) => caveat.id), "mantle/gas-token")
    assert.isFalse(declaration.forkOnly)
  })

  it("refuse a fork-only preset without a fork source, pointing at fork", () => {
    const declare = () => Devnet.make("arbitrum").add({ arb: Chain.preset(presets.arbitrum, {} as never) })
    const forked = Devnet.make("arbitrum").add({
      arb: Chain.preset(presets.arbitrum, { source: Source.fork({ url: "http://127.0.0.1:1" }) })
    })

    assert.throws(declare, /can only fork: pass source: fork\(\{ url \}\)/)
    assert.isTrue(forked.chains.arb.forkOnly)
  })

  layer(Layer.provideMerge(Devnet.layer(Presets), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("start fresh on their pinned hardfork, with their chain id", () =>
        Effect.gen(function*() {
          const chains = yield* Effect.forEach(started, (name) => Devnet.chain(Presets, name as "linea"))
          const actual = yield* Effect.forEach(chains, (chain) =>
            Effect.map(nodeHardfork(chain), (hardfork) => [chain.name, chain.chainId, hardfork]))

          assert.deepStrictEqual(
            actual,
            started.map((name) => [name, presets[name].chainId, presets[name].hardfork.toLowerCase()])
          )
        }))

      it.effect("give OP Stack presets viem's L2 actions", () =>
        Effect.gen(function*() {
          const chains = yield* Effect.forEach(opPresets, (name) => Devnet.chain(Presets, name as "unichain"))

          for (const chain of chains) {
            assert.isFunction((chain.client as unknown as { estimateL1Fee?: unknown }).estimateL1Fee)
          }
        }))
    }
  )

  // Opt-in: forks the live chain at DEVNET_FORK_RPC_<PRESET> (see CONTRIBUTING.md). Skipped without one.
  for (const [name, preset] of Object.entries(presets)) {
    const url = process.env[`DEVNET_FORK_RPC_${name.toUpperCase()}`]
    it.effect.skipIf(url === undefined)(`forks ${name} with its chain id`, () =>
      Effect.gen(function*() {
        class Forked extends Devnet.make(`fork-${name}`).add({
          live: Chain.preset(preset as typeof presets.arbitrum, { source: Source.fork({ url: url! }) })
        }) {}
        const chainId = yield* Effect.flatMap(Devnet.chain(Forked, "live"), (live) =>
          live.use((client) => client.getChainId())).pipe(Effect.provide(Devnet.layer(Forked)))

        assert.strictEqual(chainId, preset.chainId)
      }).pipe(Effect.provide(anvilServices)))
  }
})
