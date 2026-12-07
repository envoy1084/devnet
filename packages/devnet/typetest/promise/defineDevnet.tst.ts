import { defineDevnet, ethereum, opStack, tempo } from "devnet"
import type * as Devnet from "devnet/effect/Devnet"
import { describe, expect, it } from "tstyche"

describe("defineDevnet", () => {
  it("keeps the chain names and identifier in the type", () => {
    const local = defineDevnet({ id: "local", chains: { l1: ethereum(), op: opStack({ parent: "l1" }), t: tempo() } })

    expect<Devnet.Devnet.Identifier<typeof local>>().type.toBe<"local">()
    expect<Devnet.Devnet.ChainName<typeof local>>().type.toBe<"l1" | "op" | "t">()
  })

  it("rejects an undeclared parent and the handle's own member names", () => {
    expect(defineDevnet).type.not.toBeCallableWith({ chains: { op: opStack({ parent: "nope" }) } })
    expect(defineDevnet).type.not.toBeCallableWith({ chains: { stop: ethereum() } })
    // oxlint-disable-next-line unicorn/no-thenable -- the test checks that this name is refused
    expect(defineDevnet).type.not.toBeCallableWith({ chains: { then: ethereum() } })
    expect(defineDevnet).type.toBeCallableWith({ chains: { app: ethereum() } })
  })
})
