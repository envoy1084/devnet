import { describe, expect, it } from "tstyche"
import type { Address } from "viem"

import { defineDevnet, ethereum } from "devnet"
import { Bundler } from "devnet/effect"
import type { DevnetHandle, EffectChain } from "devnet/effect/internal/surface"
import {
  aa,
  type AaBundler,
  type AaBundlerPromise,
  type AaContribution,
  type AaPaymaster,
  type AaPaymasterPromise,
  type SentUserOperation
} from "devnet/modules/aa"
import type { SmartAccount } from "viem/account-abstraction"

const Local = defineDevnet({
  chains: { l1: ethereum(), app: ethereum() },
  modules: [aa({ chains: ["app"], entryPoints: ["0.7", "0.8"], accounts: ["simple", "kernel@3.3"] })]
})
type Handle = DevnetHandle<typeof Local>
declare const devnet: Handle

describe("aa", () => {
  it("types the EntryPoints the selection names, on the chains it lists", () => {
    expect<keyof Handle["app"]["aa"]["entryPoints"]>().type.toBe<"0.7" | "0.8">()
    expect(devnet.app.aa.entryPoints["0.7"].read.getNonce).type.not.toBe<never>()
    expect(devnet.app.aa.addresses["kernel@0.3.3"]).type.toBe<Address>()
    expect<Handle["l1"]>().type.not.toHaveProperty("aa")
  })

  it("adds the bundler and the paymaster, with Promise verbs on the Promise handle", () => {
    expect(devnet.app.aa.bundler.url).type.toBe<string>()
    expect(devnet.app.aa.bundler.flush()).type.toBe<Promise<void>>()
    expect(devnet.app.aa.paymaster.setPolicy({ id: "free", sponsor: "always" })).type.toBe<Promise<void>>()
    expect(devnet.app.aa.paymaster.addresses["0.7"]).type.toBe<Address | undefined>()
  })

  it("types the bundler and the paymaster from the options: present by default, undefined when turned off", () => {
    const Off = defineDevnet({
      chains: { app: ethereum() },
      modules: [aa({ chains: ["app"], bundler: "none", paymaster: false })]
    })
    const On = defineDevnet({
      chains: { app: ethereum() },
      modules: [
        aa({
          chains: ["app"],
          bundler: Bundler.dev({ bundling: "manual" }),
          // A `sponsor` function keeps its contextual type.
          paymaster: { policies: [{ id: "x", sponsor: ({ userOperation }) => userOperation.sender !== "0x" }] }
        })
      ]
    })
    expect<DevnetHandle<typeof Off>["app"]["aa"]["bundler"]>().type.toBe<undefined>()
    expect<DevnetHandle<typeof Off>["app"]["aa"]["paymaster"]>().type.toBe<undefined>()
    expect<EffectChain<typeof Off, "app">["aa"]["bundler"]>().type.toBe<undefined>()
    expect<DevnetHandle<typeof On>["app"]["aa"]["bundler"]>().type.toBe<AaBundlerPromise>()
    expect<DevnetHandle<typeof On>["app"]["aa"]["paymaster"]>().type.toBe<AaPaymasterPromise>()
    expect<EffectChain<typeof On, "app">["aa"]["bundler"]>().type.toBe<AaBundler>()
    expect<EffectChain<typeof On, "app">["aa"]["paymaster"]>().type.toBe<AaPaymaster>()
  })

  it("gives a constructor for each selected account only", () => {
    expect<keyof Handle["app"]["aa"]["accounts"]>().type.toBe<"simple" | "kernel">()
    expect(devnet.app.aa.accounts.kernel({ owner: null as never })).type.toBe<Promise<SmartAccount>>()
    expect(devnet.app.aa.sendUserOperation({ account: null as never, calls: [] })).type.toBe<
      Promise<SentUserOperation>
    >()
  })

  it("has the same members on the Effect and Promise handles", () => {
    expect<keyof AaContribution["promise"]>().type.toBe<keyof AaContribution["effect"]>()
    expect<keyof NonNullable<AaContribution["promise"]["bundler"]>>().type.toBe<
      keyof NonNullable<AaContribution["effect"]["bundler"]>
    >()
  })

  it("rejects an account no selected EntryPoint serves", () => {
    expect(aa).type.not.toBeCallableWith({ chains: ["l1"], entryPoints: ["0.6"], accounts: ["kernel@3.3"] })
    expect(aa).type.not.toBeCallableWith({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple7702"] })
    expect(aa).type.toBeCallableWith({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["safe@1.4.1", "safe7579"] })
  })
})
