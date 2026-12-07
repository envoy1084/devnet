import { assert, describe, it } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Family from "devnet/effect/Family"
import * as Source from "devnet/effect/Source"

describe("Chain", () => {
  describe("declarations", () => {
    it("default to an empty source on mainnet's hardfork at the family's block time", () => {
      const chain = Chain.ethereum()

      assert.strictEqual(chain.family, "ethereum")
      assert.strictEqual(chain.definition, Family.ethereum)
      assert.strictEqual(chain.hardfork, "mainnet")
      assert.strictEqual(chain.source._tag, "Empty")
      assert.strictEqual(chain.timestampInterval, Family.ethereum.defaults.blockTimeSeconds)
      assert.isUndefined(chain.chainId)
      assert.isTrue(Chain.isDeclaration(chain))
    })

    it("keep their options and parent", () => {
      const source = Source.state("/tmp/state.json")
      const chain = Chain.opStack({ chainId: 901, parent: "l1", hardfork: "karst", source, timestampInterval: 2 })

      assert.deepStrictEqual([chain.family, chain.chainId, chain.parent, chain.hardfork], [
        "opStack",
        901,
        "l1",
        "karst"
      ])
      assert.strictEqual(chain.source, source)
      assert.strictEqual(chain.timestampInterval, 2)
    })

    it("take a preset's chain id, hardfork and viem chain", () => {
      const preset = Family.presets.unichain
      const chain = Chain.preset(preset, { parent: "l1" })

      assert.strictEqual(chain.family, "opStack")
      assert.strictEqual(chain.chainId, preset.chainId)
      assert.strictEqual(chain.hardfork, preset.hardfork)
      assert.strictEqual(chain.viemChain, preset.viemChain)
    })

    it("a custom chain uses Ethereum's rules unless given a family", () => {
      assert.strictEqual(Chain.custom().definition.network, Family.ethereum.network)
      assert.isFalse(Chain.isDeclaration({ family: "ethereum" }))
    })
  })
})
