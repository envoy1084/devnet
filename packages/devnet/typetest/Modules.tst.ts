import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"
import type { Account, Address, Hex } from "viem"

import type { DevnetError } from "devnet/effect/DevnetError"
import { base, ethereum } from "devnet/effect/internal/chainConfig"
import { defineDevnet } from "devnet/effect/internal/declaration"
import type {
  ApiOf,
  ApplyContribution,
  ContractRef,
  DataOf,
  Effectify,
  ModuleChainsOf,
  NameOf,
  OutputsOf,
  Promisify,
  SetupErrorOf,
  SetupRequirementsOf
} from "devnet/effect/internal/moduleTypes"
import { module } from "devnet/effect/internal/setupModule"
import type { DevnetHandle, EffectChain, Requirements, SetupErrors } from "devnet/effect/internal/surface"

import { app, type config } from "./fixtures/realistic.ts"
import {
  aa,
  type AaContribution,
  type BundlerServiceId,
  canonical,
  tokens,
  type vaultAbi
} from "./fixtures/standIns.ts"

type Handle = DevnetHandle<typeof config>
declare const handle: Handle
declare const holder: Address

class Oracle extends Context.Service<Oracle, { readonly price: bigint }>()("test/Oracle") {}
class OracleDown {
  readonly _tag = "OracleDown"
}
declare const loadPrice: Effect.Effect<{ readonly price: bigint; readonly decimals: 8 }, OracleDown, Oracle>

const priced = module({ name: "priced", chains: ["l1"], setup: () => loadPrice })

interface Metadata {
  readonly version: number
  readonly tags: ReadonlyArray<string>
  readonly owner: Address
}
declare const metadata: Metadata

describe("module outputs", () => {
  it("setup return types expose data without annotations", () => {
    expect<NameOf<typeof app>>().type.toBe<"app">()
    expect<DataOf<typeof app>["contracts"]["vault"]>().type.toBe<ContractRef<typeof vaultAbi, "vault">>()
    expect<DataOf<typeof app>["usdc"]>().type.toBe<Address>()
  })

  it("expose helpers are added to the module surface", () => {
    expect<keyof ApiOf<typeof app>>().type.toBe<"deposit">()
    expect(handle.app.app.deposit).type.toBeCallableWith(handle.accounts[0]!, 1n)
    expect(handle.app.app.deposit(handle.accounts[0]!, 1n)).type.toBe<Promise<Hex>>()
  })

  it("dependsOn types ctx.modules inside setup", () => {
    type FromRef = OutputsOf<readonly [typeof tokens.ref]>
    expect<keyof FromRef>().type.toBe<"tokens">()
    expect<FromRef["tokens"]["fund"]>().type.toBeCallableWith(holder, {})

    const usdcOnly = tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } })
    type FromInstance = OutputsOf<readonly [typeof usdcOnly]>
    expect<FromInstance["tokens"]>().type.toHaveProperty("USDC")
    expect<FromInstance["tokens"]>().type.not.toHaveProperty("DAI")
  })

  it("module outputs exist only on targeted chains", () => {
    expect<Handle["app"]>().type.toHaveProperty("app")
    expect<Handle["app"]>().type.toHaveProperty("tokens")
    expect<Handle["l1"]>().type.toHaveProperty("tokens")
    expect<Handle["l1"]>().type.not.toHaveProperty("app")
    expect<Handle["op"]>().type.not.toHaveProperty("tokens")
    expect<Handle["t"]>().type.not.toHaveProperty("canonical")
  })

  it("contracts are hoisted from data.contracts and rehydrated", () => {
    expect<keyof Handle["app"]["contracts"]>().type.toBe<
      "multicall3" | "permit2" | "weth" | "safeSingletonFactory" | "USDC" | "DAI" | "vault"
    >()
    expect<keyof Handle["l1"]["contracts"]>().type.toBe<
      "multicall3" | "permit2" | "weth" | "safeSingletonFactory" | "USDC" | "DAI"
    >()
    expect<keyof Handle["t"]["contracts"]>().type.toBe<never>()
    expect(handle.app.contracts.USDC.read.balanceOf).type.toBeCallableWith([holder])
    expect(handle.app.contracts.USDC.read.balanceOf).type.not.toBeCallableWith([])
    expect(handle.app.contracts.vault.read.totalAssets()).type.toBe<Promise<bigint>>()
  })

  it("non-contract data keeps its literal types and contracts are rehydrated inside module data", () => {
    expect(handle.app.app.fee).type.toBe<30n>()
    expect(handle.app.app.usdc).type.toBe<Address>()
    expect(handle.app.app.contracts.vault.address).type.toBe<Address>()
  })

  it("interfaces are accepted by Serializable; functions, Map and Date are rejected", () => {
    expect(module).type.toBeCallableWith({ name: "meta", chains: ["l1"], setup: async () => metadata })
    expect(module).type.not.toBeCallableWith({ name: "fn", chains: ["l1"], setup: async () => ({ f: () => 1 }) })
    expect(module).type.not.toBeCallableWith({
      name: "map",
      chains: ["l1"],
      setup: async () => ({ byOwner: new Map<string, number>() })
    })
    expect(module).type.not.toBeCallableWith({ name: "date", chains: ["l1"], setup: async () => ({ at: new Date() }) })
  })

  it("Effect setup infers Data, E and R", () => {
    expect<DataOf<typeof priced>>().type.toBe<{ readonly price: bigint; readonly decimals: 8 }>()
    expect<SetupErrorOf<typeof priced>>().type.toBe<OracleDown>()
    expect<SetupRequirementsOf<typeof priced>>().type.toBe<Oracle>()

    const withPriced = defineDevnet({ chains: { l1: ethereum() }, modules: [canonical({ chains: ["l1"] }), priced] })
    expect<Requirements<typeof withPriced>>().type.toBe<Oracle>()
    expect<SetupErrors<typeof withPriced>>().type.toBe<OracleDown>()
    expect<Requirements<typeof config>>().type.toBe<never>()
  })

  it("combinators keep Data", () => {
    const uni = app.as("uni")
    expect<NameOf<typeof uni>>().type.toBe<"uni">()
    expect<DataOf<typeof uni>>().type.toBe<DataOf<typeof app>>()
    expect<ApiOf<typeof uni>>().type.toBe<ApiOf<typeof app>>()

    const onL1 = priced.on("l1", "l2")
    expect<ModuleChainsOf<typeof onL1>>().type.toBe<"l1" | "l2">()
    expect<DataOf<typeof onL1>>().type.toBe<DataOf<typeof priced>>()
    expect<SetupRequirementsOf<typeof onL1>>().type.toBe<Oracle>()
  })

  it("aa fields follow its options", () => {
    expect<keyof Handle["app"]["aa"]["entryPoints"]>().type.toBe<"0.7" | "0.8">()
    expect(handle.app.aa.bundler.kind).type.toBe<"dev">()
    expect(handle.app.aa.bundler.entryPoints).type.toBe<ReadonlyArray<"0.7" | "0.8">>()
    expect<keyof Handle["app"]["aa"]["accounts"]>().type.toBe<"simple7702" | "kernel">()
    expect<Handle["app"]["aa"]>().type.not.toHaveProperty("paymaster")
    expect<Handle["l1"]>().type.not.toHaveProperty("aa")

    const sponsored = defineDevnet({
      id: "local",
      chains: { app: base({ chainId: 8453 }) },
      modules: [aa({ chains: ["app"], entryPoints: ["0.9"], bundler: "alto", paymaster: { kind: "mock" } })]
    })
    type Sponsored = DevnetHandle<typeof sponsored>
    expect<keyof Sponsored["app"]["aa"]["entryPoints"]>().type.toBe<"0.9">()
    expect<Sponsored["app"]["aa"]["bundler"]["kind"]>().type.toBe<"alto">()
    expect<Sponsored["app"]["aa"]>().type.toHaveProperty("paymaster")

    expect<EffectChain<typeof sponsored, "app">["aa"]["bundler"]["flush"]>().type.toBe<
      Effect.Effect<void, DevnetError>
    >()
    expect<ApplyContribution<AaContribution, "local", "app", "base", {}>["services"]>().type.toBe<
      BundlerServiceId<"local", "app">
    >()
  })

  it("the Effect surface lifts Promise helpers and keeps Effect helpers", () => {
    expect<EffectChain<typeof config, "app">["app"]["deposit"]>().type.toBe<
      (from: Account, amount: bigint) => Effect.Effect<Hex, DevnetError>
    >()
    expect<EffectChain<typeof config, "app">["app"]["fee"]>().type.toBe<30n>()
  })

  it("Effectify and Promisify keep helpers that return plain values", () => {
    type Api = { readonly where: <T extends string>(tag: T) => ReadonlyArray<T> }
    expect<Effectify<Api>["where"]>().type.toBe<Api["where"]>()
    expect<Promisify<Api>["where"]>().type.toBe<Api["where"]>()
  })

  it("Effectify erases generic helpers", () => {
    type Api = {
      readonly echo: <T>(value: T) => Promise<T>
      readonly count: (address: Address) => Promise<bigint>
    }
    expect<Effectify<Api>["count"]>().type.toBe<(address: Address) => Effect.Effect<bigint, DevnetError>>()
    expect<Effectify<Api>["echo"]>().type.toBe<(value: unknown) => Effect.Effect<unknown, DevnetError>>()
  })
})
