import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"

import { createDevnet, defineDevnet, ethereum, module } from "devnet"
import * as SetupModule from "devnet/effect/SetupModule"

import { attachDevnet } from "devnet/promise/internal/attach"
import { tokenAbi, tokenBytecode } from "../fixtures/contracts/token.ts"
import { vaultAbi, vaultBytecode } from "../fixtures/contracts/vault.ts"

import { dataDirectory } from "./promise.test-utils.ts"

// An Effect setup whose helper returns an effect, so the Promise handle must run it.
const tokens = SetupModule.make({
  name: "tokens",
  chains: ["app"],
  setup: (ctx) =>
    Effect.map(ctx.deploy({ label: "USDC", abi: tokenAbi, bytecode: tokenBytecode }), (USDC) => ({ USDC })),
  expose: (ctx, data) => ({
    supply: () => Effect.promise(() => data.USDC.read.totalSupply()),
    chainName: () => ctx.chain.name
  })
})

// A Promise setup that returns an Effect.
const vault = module({
  name: "vault",
  chains: ["app"],
  dependsOn: [tokens],
  setup: (ctx) =>
    Effect.promise(() =>
      ctx.deploy({
        label: "vault",
        abi: vaultAbi,
        bytecode: vaultBytecode,
        args: [ctx.modules.tokens.USDC.address, ctx.accounts.deployer.address]
      })
    ).pipe(Effect.map((deployed) => ({ vault: deployed }))),
  expose: (_ctx, data) => ({ totalAssets: () => data.vault.read.totalAssets() })
})

describe("module", () => {
  it("gives a Promise devnet typed module outputs and contracts", async () => {
    const data = dataDirectory()
    {
      await using devnet = await createDevnet(
        defineDevnet({ id: "promise-modules", chains: { l1: ethereum(), app: ethereum() }, modules: [tokens, vault] }),
        { dataDir: data.directory, handleSignals: false }
      )

      assert.strictEqual(await devnet.app.vault.totalAssets(), BigInt(0))
      assert.strictEqual(await devnet.app.tokens.supply(), BigInt(0))
      assert.strictEqual(devnet.app.tokens.chainName(), "app")
      assert.strictEqual(await devnet.app.contracts.vault.read.asset(), devnet.app.tokens.USDC.address)
      assert.strictEqual(devnet.app.contracts.USDC, devnet.app.tokens.USDC)
      assert.isFalse("tokens" in devnet.l1)
      assert.deepStrictEqual(Object.keys(devnet.l1.contracts), [])
    }
    data.remove()
  })

  it("gives a worker attached from a cloned manifest the same outputs", async () => {
    const declaration = defineDevnet({ id: "promise-attach", chains: { app: ethereum() }, modules: [tokens, vault] })
    await using devnet = await createDevnet(declaration, { handleSignals: false })
    const manifest = structuredClone(await devnet.manifest())

    const attached = await attachDevnet(declaration, manifest)
    const assets = await attached.app.vault.totalAssets()
    const vaultAddress = attached.app.contracts.vault.address
    await attached.stop()

    assert.strictEqual(assets, BigInt(0))
    assert.strictEqual(vaultAddress, devnet.app.contracts.vault.address)
  })
})
