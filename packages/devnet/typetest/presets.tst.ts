import * as Chain from "devnet/effect/Chain"
import * as Family from "devnet/effect/Family"
import * as Source from "devnet/effect/Source"
import { describe, expect, it } from "tstyche"

const { presets } = Family
const fork = Source.fork({ url: "http://127.0.0.1:8545" })

describe("presets", () => {
  it("need a fork source when anvil can only fork them", () => {
    expect(Chain.preset).type.not.toBeCallableWith(presets.arbitrum)
    expect(Chain.preset).type.not.toBeCallableWith(presets.arbitrum, {})
    expect(Chain.preset).type.toBeCallableWith(presets.arbitrum, { source: fork })
    expect(Chain.preset).type.toBeCallableWith(presets.linea)
  })

  it("take a hardfork override from the preset's family only", () => {
    expect(Chain.preset).type.toBeCallableWith(presets.unichain, { hardfork: "isthmus" })
    expect(Chain.preset).type.toBeCallableWith(presets.linea, { hardfork: "cancun" })
    expect(Chain.preset).type.not.toBeCallableWith(presets.linea, { hardfork: "isthmus" })
    expect(Chain.preset).type.not.toBeCallableWith(presets.unichain, { hardfork: "cancun" })
  })

  it("keep the preset's chain id and the parent", () => {
    const unichain = Chain.preset(presets.unichain, { parent: "l1" })

    expect(unichain.parent).type.toBe<"l1">()
    expect(unichain.chainId).type.toBe<number | undefined>()
    expect(unichain.family).type.toBe<"opStack">()
  })
})
