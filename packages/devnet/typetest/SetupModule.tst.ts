import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { describe, expect, it } from "tstyche"
import { type Address, erc20Abi } from "viem"

import { defineDevnet, defineModule, ethereum, module, optional } from "devnet"
import type { DevnetError } from "devnet/effect/DevnetError"
import type { DevnetHandle, EffectChain } from "devnet/effect/internal/surface"
import * as SetupModule from "devnet/effect/SetupModule"

import { vaultAbi } from "./fixtures/standIns.ts"

const tokens = module({
  name: "tokens",
  chains: ["l1", "app"],
  setup: async (ctx) => ({
    USDC: await ctx.deploy({ label: "USDC", abi: erc20Abi, bytecode: "0x00" }),
    nested: { list: [await ctx.at({ label: "DAI", abi: erc20Abi, address: ctx.accounts.deployer.address })] }
  }),
  expose: (_ctx, data) => ({ supply: () => data.USDC.read.totalSupply() })
})

const vault = module({
  name: "vault",
  chains: ["app"],
  dependsOn: [tokens],
  setup: async (ctx) => {
    expect(ctx.modules.tokens.USDC.read.balanceOf).type.toBeCallableWith([ctx.accounts.deployer.address])
    expect(ctx.modules.tokens.supply()).type.toBe<Promise<bigint>>()
    return { vault: await ctx.deploy({ label: "vault", abi: vaultAbi, bytecode: "0x00" }), fee: 30n }
  },
  expose: (_ctx, data) => {
    expect(data.fee).type.toBe<30n>()
    return { deposit: (amount: bigint) => data.vault.write.deposit([amount]) }
  }
})

const Local = defineDevnet({ chains: { l1: ethereum(), app: ethereum() }, modules: [tokens, vault] })
type Handle = DevnetHandle<typeof Local>
declare const handle: Handle

describe("SetupModule", () => {
  it("module outputs are typed on their chains only", () => {
    expect(handle.app.vault.deposit(1n)).type.toBe<Promise<`0x${string}`>>()
    expect(handle.app.tokens.supply()).type.toBe<Promise<bigint>>()
    expect<Handle["l1"]>().type.not.toHaveProperty("vault")
  })

  it("contracts are keyed by label, wherever they are in the data", () => {
    expect<keyof Handle["app"]["contracts"]>().type.toBe<"USDC" | "DAI" | "vault">()
    expect<keyof Handle["l1"]["contracts"]>().type.toBe<"USDC" | "DAI">()
    expect(handle.app.contracts.vault.read.totalAssets()).type.toBe<Promise<bigint>>()
    expect(handle.app.contracts.DAI.label).type.toBe<"DAI">()
  })

  it("the Effect surface lifts Promise helpers", () => {
    expect<EffectChain<typeof Local, "app">["tokens"]["supply"]>().type.toBe<
      () => Effect.Effect<bigint, DevnetError>
    >()
  })

  it("deploy keeps the ABI and the label", () => {
    module({
      name: "probe",
      chains: ["l1"],
      setup: async (ctx) => {
        const deployed = await ctx.deploy({ label: "vault", abi: vaultAbi, bytecode: "0x00" })
        expect(deployed.label).type.toBe<"vault">()
        expect(deployed.abi).type.toBe<typeof vaultAbi>()
        const owner = ctx.accounts.deployer
        expect(ctx.deploy).type.toBeCallableWith({
          label: "vault",
          abi: vaultAbi,
          bytecode: "0x00",
          salt: "none",
          account: owner
        })
        // A CREATE2 deploy is sent by the factory, so an account would not be the sender.
        expect(ctx.deploy).type.not.toBeCallableWith({
          label: "vault",
          abi: vaultAbi,
          bytecode: "0x00",
          account: owner
        })
        return {}
      }
    })
  })

  it("an optional dependency may be undefined", () => {
    module({
      name: "probe",
      chains: ["l1"],
      dependsOn: [optional(tokens)],
      setup: async (ctx) => {
        expect<undefined>().type.toBeAssignableTo<typeof ctx.modules.tokens>()
        return {}
      }
    })
  })

  it("reusable modules take their options' encoded type and a ref", () => {
    const Options = Schema.Struct({ symbol: Schema.String, decimals: Schema.optional(Schema.Number) })
    const token = defineModule({
      name: "token",
      identifier: "test/token",
      version: "1.0.0",
      options: Options,
      setup: async (ctx, options) => {
        expect(options.symbol).type.toBe<string>()
        return { token: await ctx.deploy({ label: "token", abi: erc20Abi, bytecode: "0x00" }) }
      }
    })
    expect(token).type.toBeCallableWith({ chains: ["l1"], symbol: "USDC" })
    expect(token).type.not.toBeCallableWith({ chains: ["l1"] })
    module({
      name: "user",
      chains: ["l1"],
      dependsOn: [token.ref],
      setup: async (ctx) => {
        expect(ctx.modules.token.token.address).type.toBe<Address>()
        return {}
      }
    })
  })

  it("Effect setup takes the Effect context", () => {
    const deployed = SetupModule.make({
      name: "deployed",
      chains: ["l1"],
      dependsOn: [tokens],
      setup: (ctx) => {
        expect(ctx.modules.tokens.supply()).type.toBe<
          Effect.Effect<bigint, DevnetError>
        >()
        return Effect.map(ctx.deploy({ label: "vault", abi: vaultAbi, bytecode: "0x00" }), (v) => ({ v }))
      }
    })
    expect(SetupModule.isSetupModule(deployed)).type.toBe<boolean>()
  })

  it("setup data must be serializable", () => {
    expect(module).type.not.toBeCallableWith({ name: "fn", chains: ["l1"], setup: async () => ({ f: () => 1 }) })
  })
})
