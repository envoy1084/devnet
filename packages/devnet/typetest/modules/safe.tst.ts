import { describe, expect, it } from "tstyche"

import { defineDevnet, ethereum } from "devnet"
import type { DevnetHandle } from "devnet/effect/internal/surface"
import { safe } from "devnet/modules/safe"

const Local = defineDevnet({
  chains: { l1: ethereum(), l2: ethereum() },
  modules: [safe({ chains: ["l1"], versions: ["1.4.1"] }), safe({ chains: ["l2"] }).as("both")]
})
type Handle = DevnetHandle<typeof Local>
declare const devnet: Handle

describe("safe", () => {
  it("types each version's contracts with their ABIs", () => {
    expect(devnet.l1.safe["1.4.1"].singleton.read.VERSION()).type.toBe<Promise<string>>()
    expect(devnet.l1.safe["1.4.1"].proxyFactory.label).type.toBe<"safe-proxy-factory@1.4.1">()
  })

  it("versions narrows the outputs, and both are deployed by default", () => {
    expect<keyof Handle["l1"]["safe"]>().type.toBe<"1.4.1">()
    expect<keyof Handle["l2"]["both"]>().type.toBe<"1.3.0" | "1.4.1">()
  })

  it("rejects versions it does not know", () => {
    expect(safe).type.not.toBeCallableWith({ chains: ["l1"], versions: ["1.5.0"] })
  })
})
