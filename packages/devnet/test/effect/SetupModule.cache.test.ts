import { assert, describe, it } from "@effect/vitest"
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"

import { defineModule, module } from "devnet"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import type * as DevnetError from "devnet/effect/DevnetError"
import * as SetupModule from "devnet/effect/SetupModule"
import * as Source from "devnet/effect/Source"

import { anvilServices, startAnvil } from "../anvil.test-utils.ts"
import { eventsAbi, eventsBytecode } from "../fixtures/contracts/events.ts"
import { tokenAbi, tokenBytecode } from "../fixtures/contracts/token.ts"

/** Setup runs per module, counted across devnets. */
const runs = new Map<string, number>()
const count = (name: string): number => {
  runs.set(name, (runs.get(name) ?? 0) + 1)
  return runs.get(name)!
}
const runsOf = (...names: ReadonlyArray<string>) => names.map((name) => runs.get(name) ?? 0)

const token = defineModule({
  name: "token",
  identifier: "test/cache/token",
  version: "1",
  options: Schema.Struct({ tag: Schema.String }),
  setup: async (ctx, options) => {
    count(`token:${options.tag}`)
    return { token: await ctx.deploy({ label: "token", abi: tokenAbi, bytecode: tokenBytecode }) }
  }
})

// Reads a file, so the file is part of its layer's key.
const reader = (file: string) =>
  module({
    name: "reader",
    version: "1",
    chains: ["l1"],
    dependsOn: [token.ref],
    setup: async (ctx) => {
      count("reader")
      const bytes = await ctx.readFile(file)
      return { size: bytes.length }
    }
  })

const last = module({
  name: "last",
  version: "1",
  chains: ["l1"],
  dependsOn: [{ name: "reader" } as never],
  setup: async (ctx) => {
    count("last")
    return { other: await ctx.deploy({ label: "other", abi: tokenAbi, bytecode: tokenBytecode }) }
  }
})

const declare = (id: string, file: string, tag = "a") =>
  Devnet.make(id).add({ l1: Chain.ethereum() }).enable(token({ chains: ["l1"], tag }), reader(file), last)

/** Starts a devnet with the cache in `directory`, reads what the test needs, and stops it. */
const withDevnet = <D extends Devnet.Devnet.Any, A>(
  devnet: D,
  directory: string,
  read: (context: Context.Context<never>) => Effect.Effect<A, DevnetError.DevnetError>,
  mode: SetupModule.CacheMode = "use"
) =>
  Effect.scoped(Effect.gen(function*() {
    const context = yield* Layer.build(Devnet.layer(devnet) as Layer.Layer<never, DevnetError.DevnetError>)
    return yield* read(context)
  })).pipe(
    Effect.provideService(SetupModule.CacheDirectory, directory),
    Effect.provideService(SetupModule.CacheMode, mode),
    Effect.provide(anvilServices)
  )

// The head of l1 and the token's address, read from a started devnet's context.
const headOf = (devnet: Devnet.Devnet.Any) => (context: Context.Context<never>) =>
  Effect.gen(function*() {
    const l1 = (yield* Effect.orDie(
      Effect.provideContext(Effect.service(Devnet.chain(devnet, "l1")), context as never)
    )) as unknown as
      & Chain.Handle
      & { readonly token: { readonly token: { readonly address: string } } }
    const block = yield* l1.use((client) => client.getBlock())
    return { number: block.number, token: l1.token.token.address }
  })

const scratch = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "devnet-cache-" })
  const input = path.join(directory, "input.txt")
  yield* fs.writeFileString(input, "one")
  return { cache: path.join(directory, "cache"), input, fs }
})

describe("SetupModule cache", () => {
  it.live("builds every layer once, then starts from the cache without running setup", () =>
    Effect.scoped(Effect.gen(function*() {
      const { cache, input } = yield* scratch
      const devnet = declare("cache-full", input)
      const before = runsOf("token:a", "reader", "last")

      const first = yield* withDevnet(devnet, cache, headOf(devnet))
      const second = yield* withDevnet(devnet, cache, headOf(devnet))

      assert.deepStrictEqual(runsOf("token:a", "reader", "last"), before.map((n) => n + 1))
      assert.deepStrictEqual(second, first)
    })).pipe(Effect.provide(anvilServices)))

  it.live("rebuilds from the module whose options change, and only the layers after it", () =>
    Effect.scoped(Effect.gen(function*() {
      const { cache, input } = yield* scratch
      yield* withDevnet(declare("cache-options", input, "a"), cache, () => Effect.void)
      const before = runsOf("token:a", "token:b", "reader", "last")

      yield* withDevnet(declare("cache-options", input, "b"), cache, () => Effect.void)

      assert.deepStrictEqual(runsOf("token:a", "token:b", "reader", "last"), [
        before[0]!,
        before[1]! + 1,
        before[2]! + 1,
        before[3]! + 1
      ])
    })).pipe(Effect.provide(anvilServices)))

  it.live("rebuilds from the module whose input file changes", () =>
    Effect.scoped(Effect.gen(function*() {
      const { cache, fs, input } = yield* scratch
      const devnet = declare("cache-input", input)
      yield* withDevnet(devnet, cache, () => Effect.void)
      const before = runsOf("token:a", "reader", "last")

      yield* fs.writeFileString(input, "two")
      yield* withDevnet(devnet, cache, () => Effect.void)

      assert.deepStrictEqual(runsOf("token:a", "reader", "last"), [before[0]!, before[1]! + 1, before[2]! + 1])
    })).pipe(Effect.provide(anvilServices)))

  it.live("rebuilds a module whose directory input gains or changes an included file", () =>
    Effect.scoped(Effect.gen(function*() {
      const { cache, fs, input } = yield* scratch
      const path = yield* Path.Path
      const source = path.join(path.dirname(input), "src")
      yield* fs.makeDirectory(path.join(source, "nested"), { recursive: true })
      yield* fs.writeFileString(path.join(source, "module.ts"), "one")
      const sourced = module({
        name: "sourced",
        version: "1",
        chains: ["l1"],
        inputs: { src: { directory: source, include: ["**/*.ts"] } },
        setup: async () => ({ value: count("sourced") })
      })
      const devnet = Devnet.make("cache-directory").add({ l1: Chain.ethereum() }).enable(sourced)
      const build = withDevnet(devnet, cache, () => Effect.void)
      yield* build
      const before = runsOf("sourced")[0]!

      yield* build
      yield* fs.writeFileString(path.join(source, "notes.md"), "not included")
      yield* build
      const unchanged = runsOf("sourced")[0]!
      yield* fs.writeFileString(path.join(source, "nested", "helper.ts"), "added")
      yield* build
      const added = runsOf("sourced")[0]!
      yield* fs.writeFileString(path.join(source, "nested", "helper.ts"), "edited")
      yield* build

      assert.deepStrictEqual([unchanged, added, runsOf("sourced")[0]!], [before, before + 1, before + 2])
    })).pipe(Effect.provide(anvilServices)))

  it.live("keeps the setup's blocks and logs in a full cache", () =>
    Effect.scoped(Effect.gen(function*() {
      const { cache } = yield* scratch
      const emitter = module({
        name: "emitter",
        version: "1",
        chains: ["l1"],
        setup: async (ctx) => {
          count("emitter")
          const events = await ctx.deploy({ label: "events", abi: eventsAbi, bytecode: eventsBytecode })
          await ctx.write(events, "emitAll", [])
          await ctx.write(events, "emitAll", [])
          return { events }
        }
      })
      const devnet = Devnet.make("cache-history", { cache: { kind: "full" } })
        .add({ l1: Chain.ethereum() })
        .enable(emitter)
      const logsOf = Effect.fnUntraced(function*(context: Context.Context<never>) {
        const l1 = yield* Effect.orDie(
          Effect.provideContext(Effect.service(Devnet.chain(devnet, "l1")), context as never)
        ) as Effect.Effect<Chain.Handle>
        return yield* l1.use((client) => client.getLogs({ fromBlock: BigInt(0), toBlock: "latest" }))
      })
      const built = yield* withDevnet(devnet, cache, logsOf)
      const before = runsOf("emitter")[0]!

      const loaded = yield* withDevnet(devnet, cache, logsOf)

      assert.strictEqual(runsOf("emitter")[0], before)
      // Two `emitAll` calls, four events each.
      assert.strictEqual(loaded.length, 8)
      assert.deepStrictEqual(loaded, built)
    })).pipe(Effect.provide(anvilServices)))

  it.live("rebuilds an inline module whose setup text changes", () =>
    Effect.scoped(Effect.gen(function*() {
      const { cache } = yield* scratch
      const first = module({ name: "inline", chains: ["l1"], setup: async () => ({ value: count("inline:1") }) })
      const edited = module({ name: "inline", chains: ["l1"], setup: async () => ({ value: count("inline:2") }) })
      const withInline = (inline: typeof first) =>
        Devnet.make("cache-inline").add({ l1: Chain.ethereum() }).enable(inline)
      yield* withDevnet(withInline(first), cache, () => Effect.void)
      yield* withDevnet(withInline(first), cache, () => Effect.void)
      yield* withDevnet(withInline(edited), cache, () => Effect.void)

      assert.deepStrictEqual(runsOf("inline:1", "inline:2"), [1, 1])
    })).pipe(Effect.provide(anvilServices)))

  it.live("reruns only the last module when its layer's state no longer matches its manifest", () =>
    Effect.scoped(Effect.gen(function*() {
      const { cache, fs, input } = yield* scratch
      const devnet = declare("cache-corrupt", input)
      const first = yield* withDevnet(devnet, cache, headOf(devnet))
      const manifests = (yield* fs.readDirectory(cache, { recursive: true })).filter((entry) =>
        entry.endsWith("layer.state.manifest.json")
      )
      const layers = yield* Effect.forEach(
        manifests,
        (entry) =>
          Effect.map(fs.readFileString(`${cache}/${entry}`), (text) => ({
            entry,
            module: (JSON.parse(text) as { readonly modules: { readonly layer: { readonly module: string } } }).modules
              .layer.module
          }))
      )
      const last = layers.find((layer) => layer.module === "last")!.entry
      yield* fs.writeFileString(`${cache}/${last.replace(/manifest\.json$/, "json.gz")}`, "not gzip")
      const before = runsOf("token:a", "reader", "last")

      const second = yield* withDevnet(devnet, cache, headOf(devnet))

      assert.deepStrictEqual(runsOf("token:a", "reader", "last"), [before[0]!, before[1]!, before[2]! + 1])
      assert.deepStrictEqual(second, first)
    })).pipe(Effect.provide(anvilServices)))

  it.live("fails in frozen mode when a layer is missing or stale", () =>
    Effect.scoped(Effect.gen(function*() {
      const { cache, fs, input } = yield* scratch
      const devnet = declare("cache-frozen", input)

      const missing = yield* Effect.flip(withDevnet(devnet, cache, () => Effect.void, "frozen"))
      yield* withDevnet(devnet, cache, () => Effect.void)
      yield* withDevnet(devnet, cache, () => Effect.void, "frozen")
      yield* fs.writeFileString(input, "changed")
      const stale = yield* Effect.flip(withDevnet(devnet, cache, () => Effect.void, "frozen"))

      assert.strictEqual(missing.reason._tag, "StateInvalid")
      assert.include(missing.message, `module "token"`)
      assert.strictEqual(stale.reason._tag, "StateInvalid")
      assert.include(stale.message, `module "reader"`)
      assert.include(stale.message, "an input changed")
    })).pipe(Effect.provide(anvilServices)))

  it.live("lets two devnets build one cache at once", () =>
    Effect.scoped(Effect.gen(function*() {
      const { cache, fs, input } = yield* scratch
      const [a, b] = yield* Effect.all([
        withDevnet(declare("cache-a", input), cache, headOf(declare("cache-a", input))),
        withDevnet(declare("cache-b", input), cache, headOf(declare("cache-b", input)))
      ], { concurrency: "unbounded" })
      const entries = yield* fs.readDirectory(cache, { recursive: true })

      assert.deepStrictEqual(a, b)
      assert.deepStrictEqual(entries.filter((entry) => entry.includes(".tmp-")), [])
      assert.strictEqual(entries.filter((entry) => entry.endsWith("layer.state.json.gz")).length, 3)
    })).pipe(Effect.provide(anvilServices)))

  it.live("never caches a devnet that starts at the wall clock", () =>
    Effect.scoped(Effect.gen(function*() {
      const { cache } = yield* scratch
      const devnet = Devnet.make("cache-now", { genesisTimestamp: "now" })
        .add({ l1: Chain.ethereum() })
        .enable(token({ chains: ["l1"], tag: "now" }))
      const before = runsOf("token:now")

      yield* withDevnet(devnet, cache, () => Effect.void)
      yield* withDevnet(devnet, cache, () => Effect.void)

      assert.deepStrictEqual(runsOf("token:now"), [before[0]! + 2])
    })).pipe(Effect.provide(anvilServices)))

  it.live("keys a fork by its chain id and block, never its URL", () =>
    Effect.scoped(Effect.gen(function*() {
      const { cache } = yield* scratch
      const upstream = yield* startAnvil()
      const url = new URL(upstream.rpcUrl)
      const forked = (host: string) =>
        Devnet.make("cache-fork").add({
          l1: Chain.ethereum({
            source: Source.fork({
              url: Redacted.make(`http://${host}:${url.port}`),
              blockNumber: BigInt(0)
            })
          })
        }).enable(token({ chains: ["l1"], tag: "fork" }))
      const before = runsOf("token:fork")

      yield* withDevnet(forked("127.0.0.1"), cache, () => Effect.void)
      yield* withDevnet(forked("localhost"), cache, () => Effect.void)

      assert.deepStrictEqual(runsOf("token:fork"), [before[0]! + 1])
    })).pipe(Effect.provide(anvilServices)))
})
