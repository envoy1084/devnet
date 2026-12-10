import { assert, describe, it } from "@effect/vitest"
import * as Family from "devnet/effect/Family"
import * as Hardfork from "devnet/effect/Hardfork"
import * as Result from "effect/Result"
import { zksync } from "viem/chains"

const families = [Family.ethereum, Family.opStack, Family.base, Family.tempo, Family.monad, Family.celo]

describe("Family", () => {
  it("maps each family to its anvil network and hardfork namespace", () => {
    assert.deepStrictEqual(families.map((family) => [family.name, family.network, family.hardforkNamespace]), [
      ["ethereum", "ethereum", "ethereum"],
      ["opStack", "optimism", "optimism"],
      ["base", "base", "base"],
      ["tempo", "tempo", "tempo"],
      ["monad", "monad", "monad"],
      ["celo", "celo", "ethereum"]
    ])
  })

  it("pins a zero base fee everywhere but Tempo, and a block interval per family", () => {
    assert.deepStrictEqual(families.map((family) => family.defaults.baseFee), [
      BigInt(0),
      BigInt(0),
      BigInt(0),
      undefined,
      BigInt(0),
      BigInt(0)
    ])
    assert.deepStrictEqual(families.map((family) => family.defaults.blockTimeSeconds), [12, 2, 2, 1, 1, 1])
  })

  it("only OP Stack families get OP actions, and Tempo has no account abstraction", () => {
    assert.deepStrictEqual(families.filter((family) => family.opFamily).map((family) => family.name), [
      "opStack",
      "base"
    ])
    assert.notInclude([...Family.tempo.capabilities], "aa")
  })

  it("custom uses its base family's anvil settings and its own viem chain", () => {
    const zk = Family.custom({ chain: zksync, base: Family.opStack })

    assert.strictEqual(zk.name, "custom")
    assert.strictEqual(zk.network, "optimism")
    assert.strictEqual(zk.hardforkNamespace, "optimism")
    assert.strictEqual(zk.viemChain, zksync)
    assert.strictEqual(Family.custom({ chain: zksync }).network, "ethereum")
  })

  it("presets pin their viem chain's id and a hardfork of their family", () => {
    const table = Hardfork.tables.at(-1)!
    const presets = Object.values(Family.presets)
    const resolves = (preset: typeof presets[number]) =>
      Result.isSuccess(Hardfork.resolve({ namespace: preset.family.hardforkNamespace, input: preset.hardfork, table }))

    assert.deepStrictEqual(presets.filter((preset) => preset.chainId !== preset.viemChain.id), [])
    assert.deepStrictEqual(presets.filter((preset) => !resolves(preset)), [])
    assert.deepStrictEqual(presets.filter((preset) => !preset.source.startsWith("https://")), [])
    assert.isTrue(Family.presets.arbitrum.forkOnly)
  })

  it("guards tell families and presets apart", () => {
    assert.isTrue(Family.isFamily(Family.ethereum))
    assert.isFalse(Family.isFamily(Family.presets.ink))
    assert.isTrue(Family.isPreset(Family.presets.ink))
  })
})
