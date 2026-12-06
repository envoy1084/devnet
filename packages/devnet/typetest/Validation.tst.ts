import { describe, expect, it } from "tstyche"

import { base, ethereum, opStack, tempo } from "devnet/effect/internal/chainConfig"
import { defineDevnet, make } from "devnet/effect/internal/declaration"
import { module } from "devnet/effect/internal/moduleTypes"

import { app } from "./fixtures/realistic.ts"
import { aa, canonical, tokens } from "./fixtures/standIns.ts"

const usd = tokens({ chains: ["app"], tokens: { USDC: { decimals: 6 } } })
const chains = { l1: ethereum(), app: base({ chainId: 8453 }), t: tempo() }
const declared = make("x").add(chains)

describe("chain validation", () => {
  it("a parent must be declared", () => {
    expect(defineDevnet).type.not.toBeCallableWith({ chains: { op: opStack({ chainId: 10, parent: "l1" }) } })
    expect(defineDevnet).type.toBeCallableWith({
      chains: { l1: ethereum(), op: opStack({ chainId: 10, parent: "l1" }) }
    })
    expect(make("x").add).type.not.toBeCallableWith({ op: opStack({ chainId: 10, parent: "l1" }) })
  })

  it("an OP Stack parent must be an ethereum-family chain", () => {
    expect(defineDevnet).type.not.toBeCallableWith({
      chains: { t: tempo(), op: opStack({ chainId: 10, parent: "t" }) }
    })
    expect(make("x").add({ t: tempo() }).add).type.not.toBeCallableWith({ op: opStack({ chainId: 10, parent: "t" }) })
  })

  it("the builder accepts a parent declared by an earlier add", () => {
    expect(make("x").add({ l1: ethereum() }).add).type.toBeCallableWith({ op: opStack({ chainId: 10, parent: "l1" }) })
  })
})

describe("module validation", () => {
  it("module names must not collide with chain handle members", () => {
    expect(defineDevnet).type.not.toBeCallableWith({
      chains,
      modules: [module({ name: "contracts", chains: ["l1"], setup: async () => ({}) })]
    })
    expect(declared.enable).type.not.toBeCallableWith(module({ name: "mine", chains: ["l1"], setup: async () => ({}) }))
    expect(declared.enable).type.toBeCallableWith(module({ name: "mining", chains: ["l1"], setup: async () => ({}) }))
  })

  it("module names are unique across one call and across enable calls", () => {
    expect(defineDevnet).type.not.toBeCallableWith({ chains, modules: [usd, usd] })
    expect(declared.enable).type.not.toBeCallableWith(usd, usd)
    expect(declared.enable(usd).enable).type.not.toBeCallableWith(usd)
    expect(declared.enable(usd).enable).type.not.toBeCallableWith(usd.as("stable"))
    expect(declared.enable(usd).enable).type.toBeCallableWith(usd.as("stable").on("l1"))
  })

  it("modules may only list declared chains", () => {
    expect(defineDevnet).type.not.toBeCallableWith({ chains, modules: [canonical({ chains: ["l2"] })] })
    expect(declared.enable).type.not.toBeCallableWith(canonical({ chains: ["l1", "l2"] }))
  })

  it("dependencies must be enabled on every chain the module targets", () => {
    expect(defineDevnet).type.not.toBeCallableWith({ chains, modules: [app] })
    expect(defineDevnet).type.not.toBeCallableWith({
      chains,
      modules: [tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } }), app]
    })
    expect(defineDevnet).type.toBeCallableWith({ chains, modules: [usd, app] })
    expect(declared.enable).type.not.toBeCallableWith(app)
    expect(declared.enable(usd).enable).type.toBeCallableWith(app)
  })

  it("process modules need their capability on every targeted chain", () => {
    expect(defineDevnet).type.not.toBeCallableWith({
      chains,
      modules: [aa({ chains: ["t"], entryPoints: ["0.7"] })]
    })
    expect(declared.enable).type.not.toBeCallableWith(aa({ chains: ["app", "t"], entryPoints: ["0.7"] }))
    expect(declared.enable).type.toBeCallableWith(aa({ chains: ["app"], entryPoints: ["0.7"] }))
  })

  it("two modules on one chain cannot export the same contract label", () => {
    const copy = canonical({ chains: ["l1"] }).as("canonical2")
    expect(defineDevnet).type.not.toBeCallableWith({ chains, modules: [canonical({ chains: ["l1"] }), copy] })
    expect(defineDevnet).type.toBeCallableWith({ chains, modules: [canonical({ chains: ["app"] }), copy] })
    expect(declared.enable(canonical({ chains: ["l1"] })).enable).type.not.toBeCallableWith(copy)
  })
})
