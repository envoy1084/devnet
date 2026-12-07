import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Family from "devnet/effect/Family"
import { describe, expect, it } from "tstyche"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) }) {}

describe("Devnet", () => {
  it("names the identifier and chains of a declaration", () => {
    expect<Devnet.Devnet.Identifier<typeof Local>>().type.toBe<"local">()
    expect<Devnet.Devnet.ChainName<typeof Local>>().type.toBe<"l1" | "op">()
    expect(Local).type.toBeAssignableTo<Devnet.Devnet.Any>()
  })

  it("rejects the handle members added by the runtime as chain names", () => {
    expect(Devnet.define).type.not.toBeCallableWith({ chains: { status: Chain.ethereum() } })
    expect(Devnet.define).type.not.toBeCallableWith({ chains: { restart: Chain.ethereum() } })
    expect(Devnet.define).type.not.toBeCallableWith({ chains: { isolation: Chain.ethereum() } })
  })
})

describe("Chain", () => {
  it("a preset keeps its family and chain id in the type", () => {
    const unichain = Chain.preset(Family.presets.unichain, { parent: "l1" })

    expect(unichain).type.toBeAssignableTo<Chain.Declaration<"opStack", number, "l1">>()
    expect(Chain.ethereum({ chainId: 7 })).type.toBe<Chain.Declaration<"ethereum", 7, undefined>>()
  })
})
