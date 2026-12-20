import { assert, describe, it, layer } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import { module } from "devnet"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import type * as DevnetError from "devnet/effect/DevnetError"
import * as Module from "devnet/effect/Module"
import * as SetupModule from "devnet/effect/SetupModule"
import * as Snapshot from "devnet/effect/Snapshot"

import { anvilServices } from "../anvil.test-utils.ts"
import { tokenAbi, tokenBytecode } from "../fixtures/contracts/token.ts"
import { vaultAbi, vaultBytecode } from "../fixtures/contracts/vault.ts"

const runs: Array<string> = []

const tokens = SetupModule.make({
  name: "tokens",
  chains: ["l1", "app"],
  setup: (ctx) =>
    Effect.sync(() => runs.push(`tokens@${ctx.chain.name}`)).pipe(
      Effect.andThen(ctx.deploy({ label: "USDC", abi: tokenAbi, bytecode: tokenBytecode })),
      Effect.map((USDC) => ({ USDC, decimals: 6 }))
    ),
  expose: (_ctx, data) => ({ supply: () => data.USDC.read.totalSupply() })
})

const vault = module({
  name: "vault",
  chains: ["app"],
  dependsOn: [tokens],
  setup: async (ctx) => {
    runs.push(`vault@${ctx.chain.name}`)
    const deployed = await ctx.deploy({
      label: "vault",
      abi: vaultAbi,
      bytecode: vaultBytecode,
      args: [ctx.modules.tokens.USDC.address, ctx.accounts.deployer.address]
    })
    // Its supply helper is a Promise here, in a Promise setup.
    const supply = await ctx.modules.tokens.supply()
    return { vault: deployed, fee: BigInt(30), supplyAtSetup: supply }
  },
  expose: (_ctx, data) => ({
    totalAssets: () => data.vault.read.totalAssets(),
    feeBps: () => data.fee
  })
})

// A process module that reads a setup module's outputs.
const reader = Module.define()({
  name: "reader",
  dependsOn: [{ name: "vault" }],
  start: (context) =>
    Effect.succeed({
      chain: () => ({
        vaultAddress: (context.outputs("vault", "app") as { readonly vault: { readonly address: string } }).vault
          .address
      })
    })
})

// A setup module with a start half: its instance's chain fields join the module's outputs.
interface Pinger extends Module.Contribution {
  readonly effect: { readonly ping: string }
  readonly promise: { readonly ping: string }
}
const pinger = SetupModule.define<Pinger>()({
  name: "pinger",
  identifier: "test/pinger",
  version: "1",
  setup: (ctx) => Effect.succeed({ deployer: ctx.accounts.deployer.address }),
  start: (context) =>
    Effect.succeed({
      chain: (chain) => ({
        ping: `pong from ${(context.outputs("pinger", chain) as { readonly deployer: string }).deployer}`
      })
    })
})

class Local extends Devnet.make("modules").add({ l1: Chain.ethereum(), app: Chain.ethereum() }).enable(
  tokens,
  vault,
  reader({ chains: ["app"] }),
  pinger({ chains: ["l1"] })
) {}

describe("SetupModule pipeline", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("runs each module once per chain, dependencies first", () =>
        Effect.sync(() => {
          assert.deepStrictEqual(runs.filter((run) => run.endsWith("@app")), ["tokens@app", "vault@app"])
          assert.deepStrictEqual(runs.filter((run) => run.endsWith("@l1")), ["tokens@l1"])
        }))

      it.effect("puts module outputs and contracts on the chains it lists", () =>
        Effect.gen(function*() {
          const app = yield* Devnet.chain(Local, "app")
          const l1 = yield* Devnet.chain(Local, "l1")

          assert.strictEqual(yield* app.vault.totalAssets(), BigInt(0))
          // A helper that returns a plain value stays a plain function on the Effect handle.
          assert.strictEqual(app.vault.feeBps(), BigInt(30))
          assert.strictEqual(app.vault.fee, BigInt(30))
          assert.strictEqual(app.vault.vault.address, app.contracts.vault.address)
          assert.strictEqual(app.contracts.vault, app.vault.vault)
          assert.deepStrictEqual(Object.keys(app.contracts).sort(), ["USDC", "vault"])
          assert.deepStrictEqual(Object.keys(l1.contracts), ["USDC"])
          assert.isFalse("vault" in l1)
          assert.strictEqual(
            yield* app.use(() => app.contracts.vault.read.asset()),
            app.tokens.USDC.address
          )
        }))

      it.effect("gives each module's outputs as a keyed service", () =>
        Effect.gen(function*() {
          const outputs = yield* Devnet.module(Local, "app", "vault")
          const app = yield* Devnet.chain(Local, "app")

          assert.strictEqual(outputs, app.vault)
          assert.strictEqual(yield* (yield* Devnet.module(Local, "l1", "tokens")).supply(), BigInt(0))
        }))

      it.effect("deploys at addresses only the module and label decide", () =>
        Effect.gen(function*() {
          const app = yield* Devnet.chain(Local, "app")
          const l1 = yield* Devnet.chain(Local, "l1")

          assert.strictEqual(app.tokens.USDC.address, l1.tokens.USDC.address)
          assert.strictEqual(
            yield* app.use(() => app.contracts.vault.read.owner()),
            "0x3dAd94372105b4de3B51905D30be7952F3E2c4cC"
          )
        }))

      it.effect("lets process modules read setup outputs", () =>
        Effect.gen(function*() {
          const app = yield* Devnet.chain(Local, "app")

          assert.strictEqual(
            (app as unknown as { readonly vaultAddress: string }).vaultAddress,
            app.vault.vault.address
          )
        }))

      it.effect("adds a setup module's start fields to its outputs", () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Local, "l1")

          assert.strictEqual(l1.pinger.ping, "pong from 0x07059C5D7f772117A72D48baDe9F47b06C122889")
          assert.strictEqual(l1.pinger.deployer, "0x07059C5D7f772117A72D48baDe9F47b06C122889")
        }))

      it.effect("keeps module state in the baseline, so reset does not run setup again", () =>
        Effect.gen(function*() {
          const before = runs.length
          yield* Snapshot.reset(Local)
          const app = yield* Devnet.chain(Local, "app")

          assert.isDefined(yield* app.use((client) => client.getCode({ address: app.vault.vault.address })))
          assert.strictEqual(runs.length, before)
        }))

      it.effect("records each module's data in the manifest", () =>
        Effect.gen(function*() {
          const manifest = yield* Devnet.describe(Local)
          const entry = manifest.chains.app!.modules.vault as {
            readonly setup: { readonly data: { readonly fee: unknown } }
          }

          assert.deepStrictEqual(entry.setup.data.fee, { $bigint: "30" })
          assert.deepStrictEqual(Object.keys(manifest.chains.l1!.modules).sort(), ["pinger", "tokens"])
        }))
    }
  )

  describe("failures", () => {
    const build = <D extends Devnet.Devnet.Any>(devnet: D) =>
      Effect.scoped(Layer.build(Devnet.layer(devnet) as Layer.Layer<unknown, DevnetError.DevnetError>)).pipe(
        Effect.provide(anvilServices),
        Effect.flip
      )

    it.live("fails with ModuleFailed when a setup fails", () =>
      Effect.gen(function*() {
        const broken = module({
          name: "broken",
          chains: ["l1"],
          setup: async () => {
            throw new Error("no luck")
          }
        })
        class Broken extends Devnet.make("broken").add({ l1: Chain.ethereum() }).enable(broken) {}
        const error = yield* build(Broken)

        assert.strictEqual(error.reason._tag, "ModuleFailed")
        assert.deepInclude(error.reason, { module: "broken", chain: "l1", phase: "Setup" })
      }))

    it.live("fails when setup returns data that cannot be stored", () =>
      Effect.gen(function*() {
        const leaky = module({ name: "leaky", chains: ["l1"], setup: async () => ({ at: new Date(0) }) as never })
        class Leaky extends Devnet.make("leaky").add({ l1: Chain.ethereum() }).enable(leaky) {}
        const error = yield* build(Leaky)

        assert.strictEqual(error.reason._tag, "ModuleFailed")
        assert.include(String((error.reason as { readonly cause: unknown }).cause), "data.at is a Date")
      }))

    it.live("runs setup with automine on a manual-mining chain, then restores manual mining", () =>
      Effect.gen(function*() {
        const deploys = SetupModule.make({
          name: "deploys",
          chains: ["l1"],
          setup: (ctx) => Effect.map(ctx.deploy({ label: "T", abi: tokenAbi, bytecode: tokenBytecode }), (T) => ({ T }))
        })
        class Manual extends Devnet.make("manual").add({
          l1: Chain.ethereum({ anvil: { mining: { mode: "manual" } } })
        }).enable(deploys) {}
        const automine = yield* Effect.scoped(
          Effect.gen(function*() {
            const context = yield* Layer.build(Devnet.layer(Manual))
            const l1 = yield* Effect.provideContext(Devnet.chain(Manual, "l1"), context)
            return yield* l1.use((client) => client.request({ method: "anvil_getAutomine" } as never))
          })
        ).pipe(Effect.provide(anvilServices))

        assert.strictEqual(automine, false)
      }))

    it.live("dies when two modules export one contract label on a chain", () =>
      Effect.gen(function*() {
        const first = SetupModule.make({
          name: "first",
          chains: ["l1"],
          setup: (ctx) => Effect.map(ctx.deploy({ label: "T", abi: tokenAbi, bytecode: tokenBytecode }), (T) => ({ T }))
        })
        const second = SetupModule.make({
          name: "second",
          chains: ["l1"],
          setup: (ctx) =>
            Effect.map(
              ctx.deploy({ label: "T", abi: tokenAbi, bytecode: tokenBytecode, salt: "none" }),
              (T) => ({ T })
            )
        })
        class Clash extends Devnet.make("clash").add({ l1: Chain.ethereum() }).enable(first, second as never) {}
        const exit = yield* Effect.exit(
          Effect.scoped(Layer.build(Devnet.layer(Clash))).pipe(Effect.provide(anvilServices))
        )

        assert.include(String(exit), `contract label "T" on chain "l1" is exported by "first" and "second"`)
      }))
  })
})
