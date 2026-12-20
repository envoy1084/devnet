import { describe, expect, it } from "tstyche"

import { withChainIds } from "devnet/effect/Devnet"
import { base, ethereum, opStack, tempo } from "devnet/effect/internal/chainConfig"
import { chain, defineDevnet, make } from "devnet/effect/internal/declaration"
import type { ChainNames, ChainsOf, DevnetHandle, IdOf, ModulesOf } from "devnet/effect/internal/surface"

import type { config } from "./fixtures/realistic.ts"
import { aa, canonical, tokens } from "./fixtures/standIns.ts"

const built = make("devnet")
  .add({ l1: ethereum(), app: base({ chainId: 8453 }), op: opStack({ chainId: 901, parent: "l1" }), t: tempo() })
  .enable(
    canonical({ chains: ["l1", "app"] }),
    tokens({ chains: ["l1", "app"], tokens: { USDC: { decimals: 6 }, DAI: { decimals: 18 } } }),
    aa({ chains: ["app"], entryPoints: ["0.7", "0.8"], accounts: ["simple7702", "kernel@3.3"], bundler: "dev" })
  )

class Local extends make("local").add({ l1: ethereum(), op: opStack({ chainId: 901, parent: "l1" }) }) {}

describe("declaration", () => {
  it("record and builder produce the same chains and identifier", () => {
    expect<ChainNames<typeof built>>().type.toBe<ChainNames<typeof config>>()
    expect<IdOf<typeof built>>().type.toBe<"devnet">()
    expect<ChainsOf<typeof built>["op"]>().type.toBe<ChainsOf<typeof config>["op"]>()
  })

  it("chain names are literal keys of the handle and of handle.chains", () => {
    expect<keyof DevnetHandle<typeof config>["chains"]>().type.toBe<"l1" | "app" | "op" | "t">()
    expect<DevnetHandle<typeof config>>().type.toHaveProperty("app")
    expect<DevnetHandle<typeof config>>().type.not.toHaveProperty("l3")
  })

  it("class extension keeps the declaration type", () => {
    expect<IdOf<typeof Local>>().type.toBe<"local">()
    expect<ChainNames<typeof Local>>().type.toBe<"l1" | "op">()
    expect<ModulesOf<typeof Local>>().type.toBe<never>()
  })

  it("chain keys are typed by devnet and chain", () => {
    expect(chain(Local, "op")).type.toBeAssignableTo<{ readonly key: string }>()
    expect(chain).type.not.toBeCallableWith(Local, "l3")
  })

  it("reserved chain names are rejected", () => {
    expect(defineDevnet).type.not.toBeCallableWith({ chains: { snapshot: ethereum() } })
    // oxlint-disable-next-line unicorn/no-thenable
    expect(defineDevnet).type.not.toBeCallableWith({ chains: { then: ethereum() } })
    expect(defineDevnet).type.not.toBeCallableWith({ chains: { chains: ethereum() } })
    expect(defineDevnet).type.toBeCallableWith({ chains: { mainnet: ethereum() } })
  })

  it("the builder rejects reserved and repeated chain names", () => {
    expect(make("x").add).type.not.toBeCallableWith({ revert: ethereum() })
    expect(make("x").add({ l1: ethereum() }).add).type.not.toBeCallableWith({ l1: ethereum() })
  })

  it("withChainIds changes the chain ids' types and the identifier", () => {
    const derived = withChainIds(Local, { l1: 1 })
    const named = withChainIds(Local, { l1: 1, op: 10 }, { id: "mainnet" })
    const both = withChainIds(Local, { l1: 1, op: 10 })

    expect<IdOf<typeof derived>>().type.toBe<"local@l1-1">()
    expect<IdOf<typeof named>>().type.toBe<"mainnet">()
    expect<IdOf<typeof both>>().type.toBe<`local@${string}`>()
    expect<ChainsOf<typeof named>["op"]>().type.toBe<ReturnType<typeof opStack<10, "l1">>>()
    expect<ChainNames<typeof derived>>().type.toBe<"l1" | "op">()
    expect(withChainIds).type.not.toBeCallableWith(Local, { l3: 1 })
    expect(withChainIds({ l3: 1 })).type.not.toBeCallableWith(Local)
  })
})
