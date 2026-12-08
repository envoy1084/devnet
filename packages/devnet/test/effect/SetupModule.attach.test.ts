import { assert, describe, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import { module } from "devnet"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as SetupModule from "devnet/effect/SetupModule"

import { anvilServices } from "../anvil.test-utils.ts"
import { tokenAbi, tokenBytecode } from "../fixtures/contracts/token.ts"
import { vaultAbi, vaultBytecode } from "../fixtures/contracts/vault.ts"

let setups = 0

const tokens = SetupModule.make({
  name: "tokens",
  chains: ["l1"],
  setup: (ctx) =>
    Effect.sync(() => setups++).pipe(
      Effect.andThen(ctx.deploy({ label: "USDC", abi: tokenAbi, bytecode: tokenBytecode })),
      Effect.map((USDC) => ({ USDC, minted: BigInt(10) ** BigInt(30) }))
    ),
  expose: (_ctx, data) => ({ supply: () => data.USDC.read.totalSupply() })
})

const vault = module({
  name: "vault",
  chains: ["l1"],
  dependsOn: [tokens],
  setup: async (ctx) => {
    setups++
    return {
      vault: await ctx.deploy({
        label: "vault",
        abi: vaultAbi,
        bytecode: vaultBytecode,
        args: [ctx.modules.tokens.USDC.address, ctx.accounts.deployer.address]
      })
    }
  },
  expose: (ctx, data) => ({
    totalAssets: () => data.vault.read.totalAssets(),
    asset: () => ctx.modules.tokens.USDC.address
  })
})

class Shared extends Devnet.make("attach-modules").add({ l1: Chain.ethereum() }).enable(tokens, vault) {}

const blockNumber = (chain: Chain.Handle) => chain.use((client) => client.getBlockNumber())

describe("SetupModule attach", () => {
  layer(Layer.provideMerge(Devnet.layer(Shared), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("attaches a worker from the manifest without running setup or writing", () =>
        Effect.gen(function*() {
          const shared = yield* Devnet.chain(Shared, "l1")
          const manifest = structuredClone(yield* Devnet.describe(Shared))
          const before = { setups, block: yield* blockNumber(shared) }

          const attached = yield* Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Shared, "l1")
            return {
              assets: yield* l1.vault.totalAssets(),
              asset: yield* l1.vault.asset(),
              vault: l1.contracts.vault.address,
              minted: l1.tokens.minted,
              outputs: yield* Devnet.module(Shared, "l1", "vault")
            }
          }).pipe(Effect.provide(Devnet.layerAttach(Shared, manifest)))

          assert.strictEqual(attached.assets, BigInt(0))
          assert.strictEqual(attached.asset, shared.tokens.USDC.address)
          assert.strictEqual(attached.vault, shared.vault.vault.address)
          assert.strictEqual(attached.minted, BigInt(10) ** BigInt(30))
          assert.strictEqual(attached.outputs.vault.address, shared.vault.vault.address)
          assert.deepStrictEqual({ setups, block: yield* blockNumber(shared) }, before)
        }))

      it.effect("starts an isolated copy with the module state, without running setup", () =>
        Effect.gen(function*() {
          const shared = yield* Devnet.chain(Shared, "l1")
          const manifest = yield* Devnet.describe(Shared)
          const before = setups

          const isolated = yield* Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Shared, "l1")
            return {
              rpcUrl: l1.rpcUrl,
              code: yield* l1.use((client) => client.getCode({ address: l1.vault.vault.address })),
              asset: yield* l1.use(() => l1.contracts.vault.read.asset())
            }
          }).pipe(Effect.provide(Devnet.layerIsolated(Shared, manifest)))

          assert.notStrictEqual(isolated.rpcUrl, shared.rpcUrl)
          assert.isDefined(isolated.code)
          assert.strictEqual(isolated.asset, shared.tokens.USDC.address)
          assert.strictEqual(setups, before)
        }))
    }
  )
})
