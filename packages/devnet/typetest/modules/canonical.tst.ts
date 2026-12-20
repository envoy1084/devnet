import { describe, expect, it } from "tstyche"
import type { Address } from "viem"

import { defineDevnet, ethereum, opStack } from "devnet"
import type { DevnetHandle } from "devnet/effect/internal/surface"
import { canonical } from "devnet/modules/canonical"

const Local = defineDevnet({
  chains: { l1: ethereum(), op: opStack({ parent: "l1" }), bare: ethereum() },
  modules: [canonical({ chains: ["l1", "op"] }), canonical({ chains: ["bare"], include: ["multicall3"] }).as("only")]
})
type Handle = DevnetHandle<typeof Local>
declare const devnet: Handle

describe("canonical", () => {
  it("types the singletons on the chains it lists", () => {
    expect(devnet.op.canonical.multicall3.read.getChainId()).type.toBe<Promise<bigint>>()
    expect(devnet.op.canonical.permit2.read.DOMAIN_SEPARATOR()).type.toBe<Promise<`0x${string}`>>()
    expect(devnet.l1.canonical.safeSingletonFactory).type.toBe<Address>()
    expect(devnet.l1.canonical.installed.weth).type.toBe<"installed" | "existing">()
    expect<keyof Handle["l1"]["contracts"]>().type.toBe<"multicall3" | "permit2" | "weth" | "universalSigValidator">()
    expect<Handle["bare"]>().type.not.toHaveProperty("canonical")
  })

  it("include narrows the outputs", () => {
    expect<keyof Handle["bare"]["only"]["installed"]>().type.toBe<"multicall3">()
    expect<Handle["bare"]["only"]>().type.not.toHaveProperty("permit2")
  })

  it("rejects singletons it does not know", () => {
    expect(canonical).type.not.toBeCallableWith({ chains: ["l1"], include: ["createx"] })
  })
})
