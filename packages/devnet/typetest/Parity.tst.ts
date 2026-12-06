import * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"
import { type Address, erc20Abi } from "viem"

import type { DevnetError } from "devnet/effect/DevnetError"
import { celo, custom, monad } from "devnet/effect/internal/chainConfig"
import { chain, defineDevnet, module } from "devnet/effect/internal/declaration"
import type {
  ChainServiceId,
  DevnetHandle,
  EffectChain,
  ModuleServiceId,
  Parity,
  PromiseChain
} from "devnet/effect/internal/surface"
import type { DevnetTypeError } from "devnet/effect/internal/typeError"

import { config } from "./fixtures/realistic.ts"

type Config = typeof config
declare const handle: DevnetHandle<Config>
declare const service: EffectChain<Config, "app">
declare const holder: Address

const others = defineDevnet({ chains: { c: celo(), m: monad(), x: custom({ chainId: 31337 }) } })
type Others = typeof others

describe("promise and effect parity", () => {
  it("chain handle and chain service are in parity for every family", () => {
    expect<Parity<EffectChain<Config, "l1">, PromiseChain<Config, "l1">>>().type.toBe<true>()
    expect<Parity<EffectChain<Config, "app">, PromiseChain<Config, "app">>>().type.toBe<true>()
    expect<Parity<EffectChain<Config, "op">, PromiseChain<Config, "op">>>().type.toBe<true>()
    expect<Parity<EffectChain<Config, "t">, PromiseChain<Config, "t">>>().type.toBe<true>()
    expect<Parity<EffectChain<Others, "c">, PromiseChain<Others, "c">>>().type.toBe<true>()
    expect<Parity<EffectChain<Others, "m">, PromiseChain<Others, "m">>>().type.toBe<true>()
    expect<Parity<EffectChain<Others, "x">, PromiseChain<Others, "x">>>().type.toBe<true>()
  })

  it("parity names the member path that differs", () => {
    type Promised = { readonly n: number; readonly nested: { readonly flush: () => Promise<void> } }
    expect<
      Parity<{ readonly n: string; readonly nested: { readonly flush: Effect.Effect<void, DevnetError> } }, Promised>
    >()
      .type.toBe<DevnetTypeError<`parity: member "n" differs`>>()
    expect<
      Parity<{ readonly n: number; readonly nested: { readonly flush: Effect.Effect<string, DevnetError> } }, Promised>
    >()
      .type.toBe<DevnetTypeError<`parity: member "nested.flush" differs`>>()
    expect<Parity<{ readonly n: number }, Promised>>().type.toBe<
      DevnetTypeError<`parity: member "nested" is missing`>
    >()
  })

  it("use preserves caller generics on both surfaces", () => {
    expect(handle.app.use(async () => ["a", "b"] as const)).type.toBe<Promise<readonly ["a", "b"]>>()
    expect(service.use(async () => ["a", "b"] as const)).type.toBe<Effect.Effect<readonly ["a", "b"], DevnetError>>()
    expect(
      handle.l1.use((client) =>
        client.readContract({ address: holder, abi: erc20Abi, functionName: "balanceOf", args: [holder] })
      )
    ).type.toBe<Promise<bigint>>()
    expect(
      service.use((client) => client.readContract({ address: holder, abi: erc20Abi, functionName: "decimals" }))
    ).type.toBe<Effect.Effect<number, DevnetError>>()
  })

  it("module data is identical on both surfaces; helpers differ only in Promise vs Effect", () => {
    expect(service.app.fee).type.toBe(handle.app.app.fee)
    expect(service.contracts.USDC).type.toBe(handle.app.contracts.USDC)
    expect(service.tokens.USDC).type.toBe(handle.app.tokens.USDC)
    expect(service.aa.entryPoints).type.toBe(handle.app.aa.entryPoints)
    expect(handle.app.tokens.fund(holder, { USDC: 1n })).type.toBe<Promise<void>>()
    expect(service.tokens.fund(holder, { USDC: 1n })).type.toBe<Effect.Effect<void, DevnetError>>()
    expect(service.aa.bundler.flush).type.toBe<Effect.Effect<void, DevnetError>>()
  })

  it("Devnet.module is only callable for setup modules on that chain", () => {
    expect(module).type.toBeCallableWith(config, "app", "app")
    expect(module).type.toBeCallableWith(config, "l1", "tokens")
    expect(module).type.not.toBeCallableWith(config, "l1", "app")
    expect(module).type.not.toBeCallableWith(config, "t", "tokens")
    expect(module).type.not.toBeCallableWith(config, "app", "aa")
  })

  it("services of two chains both appear in the requirements", () => {
    const program = Effect.gen(function*() {
      const l1 = yield* chain(config, "l1")
      const app = yield* chain(config, "app")
      const vault = yield* module(config, "app", "app")
      return [l1.chainId, app.chainId, vault.fee] as const
    })
    expect<Effect.Success<typeof program>>().type.toBe<readonly [number, 8453, 30n]>()
    expect<Effect.Services<typeof program>>().type.toBe<
      ChainServiceId<"devnet", "l1"> | ChainServiceId<"devnet", "app"> | ModuleServiceId<"devnet", "app", "app">
    >()
  })
})
