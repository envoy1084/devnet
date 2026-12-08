import type * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"

import { defineDevnet, ethereum } from "devnet"
import type { DevnetError } from "devnet/effect/DevnetError"
import type { DevnetHandle, EffectChain } from "devnet/effect/internal/surface"
import { tokens } from "devnet/modules/tokens"

const Local = defineDevnet({
  chains: { l1: ethereum(), app: ethereum() },
  modules: [
    tokens({
      chains: ["l1"],
      tokens: { USDC: { decimals: 6 }, OLD: { address: "0x0000000000000000000000000000000000000001" } }
    })
  ]
})
type Handle = DevnetHandle<typeof Local>
declare const devnet: Handle
declare const holder: `0x${string}`

describe("tokens", () => {
  it("types each token under its key, on the chains it lists", () => {
    expect(devnet.l1.tokens.USDC.read.balanceOf([holder])).type.toBe<Promise<bigint>>()
    expect(devnet.l1.tokens.USDC.write.mint).type.toBeCallableWith([holder, 1n])
    expect(devnet.l1.tokens.OLD).type.not.toHaveProperty("mint")
    expect<keyof Handle["l1"]["contracts"]>().type.toBe<"USDC" | "OLD">()
    expect<Handle["app"]>().type.not.toHaveProperty("tokens")
  })

  it("helpers take only declared tokens", () => {
    expect(devnet.l1.tokens.fund).type.toBeCallableWith(holder, { USDC: 1n })
    expect(devnet.l1.tokens.fund).type.not.toBeCallableWith(holder, { DAI: 1n })
    expect(devnet.l1.tokens.units).type.not.toBeCallableWith("DAI", "1")
    expect(devnet.l1.tokens.balances(holder)).type.toBe<Promise<{ readonly USDC: bigint; readonly OLD: bigint }>>()
  })

  it("the Effect handle has the helpers as effects", () => {
    expect<EffectChain<typeof Local, "l1">["tokens"]["fund"]>().type.toBeCallableWith(holder, { USDC: 1n })
    expect<ReturnType<EffectChain<typeof Local, "l1">["tokens"]["units"]>>().type.toBe<
      Effect.Effect<bigint, DevnetError>
    >()
  })
})
