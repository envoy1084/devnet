import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Source from "devnet/effect/Source"
import * as StateFile from "devnet/effect/StateFile"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as zlib from "node:zlib"
import { type Address, type Hex, numberToHex, pad } from "viem"

import { anvilServices } from "../anvil.test-utils.ts"

class Origin extends Devnet.make("origin").add({ l1: Chain.ethereum() }) {}

const addresses: ReadonlyArray<Address> = Array.from(
  { length: 50 },
  (_, index) => pad(numberToHex(0x1000 + index), { size: 20 })
)
const code = (index: number): Hex => `0x6080${numberToHex(index, { size: 2 }).slice(2)}00`

// 50 accounts with code, two storage slots, a balance and a nonce, then three blocks.
const populate = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Origin, "l1")
  yield* Effect.forEach(addresses, (address, index) =>
    l1.use(async (client) => {
      await client.setCode({ address, bytecode: code(index) })
      await client.setStorageAt({ address, index: 1, value: pad(numberToHex(index + 1)) })
      await client.setStorageAt({ address, index: 2, value: pad(numberToHex(index * 7)) })
      await client.setNonce({ address, nonce: index })
      await client.setBalance({ address, value: BigInt(index) * BigInt(1e15) })
    }), { discard: true })
  yield* l1.mine({ blocks: 3 })
})

const snapshotOf = (chain: Chain.Handle) =>
  Effect.forEach(addresses, (address) =>
    chain.use(async (client) => ({
      code: await client.getCode({ address }),
      slot1: await client.getStorageAt({ address, slot: "0x1" }),
      slot2: await client.getStorageAt({ address, slot: "0x2" }),
      nonce: await client.getTransactionCount({ address }),
      balance: await client.getBalance({ address })
    })))

// A one-chain devnet started from a state file, around `effect`.
const fromState = <A, E, R>(file: StateFile.StateFile, effect: (chain: Chain.Handle) => Effect.Effect<A, E, R>) => {
  class Loaded extends Devnet.make("loaded").add({ l1: Chain.ethereum({ source: Source.state(file.path) }) }) {}
  return Effect.flatMap(Devnet.chain(Loaded, "l1"), (chain) => effect(chain)).pipe(Effect.provide(Devnet.layer(Loaded)))
}

const Live = Layer.provideMerge(Devnet.layer(Origin), anvilServices)

describe("StateFile", () => {
  layer(Live, { timeout: "60 seconds", excludeTestServices: true })((it) => {
    it.effect("a written state loads into a new chain with every account and the head", () =>
      Effect.gen(function*() {
        yield* populate
        const l1 = yield* Devnet.chain(Origin, "l1")
        // Past anvil's 64-block finality depth, which a slim state no longer holds.
        yield* l1.mine({ blocks: 64 })
        const directory = yield* FileSystem.FileSystem.use((fs) => fs.makeTempDirectoryScoped())
        const file = yield* Effect.flatMap(StateFile.dump(l1), (dumped) =>
          StateFile.write(dumped, { directory, name: "origin" }))
        const expected = yield* snapshotOf(l1)
        const head = yield* l1.use((client) =>
          client.getBlock()
        )

        const [actual, loadedHead, checkpoints, next] = yield* fromState(file, (chain) =>
          Effect.gen(function*() {
            const accounts = yield* snapshotOf(chain)
            const latest = yield* chain.use((client) => client.getBlock())
            // Indexers wait for both tags; a slim state keeps only the head, so they must name it.
            const tags = yield* Effect.forEach(["safe", "finalized"] as const, (tag) =>
              chain.use((client) =>
                client.request({ method: "eth_getBlockByNumber", params: [tag, false] }).then((block) =>
                  block?.number ?? null
                )
              ))
            yield* chain.mine()
            return [
              accounts,
              latest,
              tags,
              yield* chain.use((client) => client.getBlock())
            ] as const
          }))

        assert.deepStrictEqual(actual, expected)
        assert.strictEqual(file.manifest.head.number, head.number)
        assert.strictEqual(file.manifest.head.timestamp, head.timestamp)
        assert.strictEqual(loadedHead.number, head.number)
        assert.strictEqual(loadedHead.timestamp, head.timestamp)
        assert.deepStrictEqual(checkpoints, [numberToHex(head.number), numberToHex(head.number)])
        assert.strictEqual(next.timestamp, head.timestamp + BigInt(12))
        assert.isAtLeast(file.manifest.accounts, 50)
      }).pipe(Effect.scoped))

    it.effect("the same state gives the same bytes, also after a reload", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Origin, "l1")
        const directory = yield* FileSystem.FileSystem.use((fs) => fs.makeTempDirectoryScoped())
        const first = yield* StateFile.dump(l1)
        const second = yield* StateFile.dump(l1)
        const file = yield* StateFile.write(first, { directory, name: "a" })
        const reloaded = yield* fromState(file, (chain) => StateFile.dump(chain))

        assert.strictEqual(second.manifest.sha256, first.manifest.sha256)
        assert.strictEqual(reloaded.manifest.sha256, first.manifest.sha256)
      }).pipe(Effect.scoped))

    it.effect("a full dump keeps past receipts, a slim one does not", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Origin, "l1")
        const directory = yield* FileSystem.FileSystem.use((fs) => fs.makeTempDirectoryScoped())
        const { hash } = yield* l1.send({ to: addresses[0]!, value: BigInt(1) })
        const full = yield* Effect.flatMap(StateFile.dump(l1, { kind: "full" }), (d) =>
          StateFile.write(d, { directory, name: "full" }))
        const slim = yield* Effect.flatMap(StateFile.dump(l1), (d) =>
          StateFile.write(d, { directory, name: "slim" }))
        const receipt = (file: StateFile.StateFile) =>
          fromState(file, (chain) => chain.use((client) => client.getTransactionReceipt({ hash }).catch(() => null)))

        assert.isNotNull(yield* receipt(full))
        assert.isNull(yield* receipt(slim))
        assert.strictEqual(full.manifest.kind, "full")
      }).pipe(Effect.scoped))

    it.effect("read refuses a corrupted file; validate refuses another chain or an older anvil", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Origin, "l1")
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const directory = yield* fs.makeTempDirectoryScoped()
        const file = yield* Effect.flatMap(StateFile.dump(l1), (d) => StateFile.write(d, { directory, name: "ok" }))
        const target: StateFile.Target = {
          chainId: l1.chainId,
          family: l1.family,
          hardfork: l1.hardfork,
          anvil: "1.10.1"
        }

        const corrupted = path.join(directory, "bad.state.json.gz")
        const json = zlib.gunzipSync(yield* fs.readFile(file.path))
        json[json.length - 2] = 0x20
        yield* fs.writeFile(corrupted, zlib.gzipSync(json))
        yield* fs.copyFile(file.manifestPath, path.join(directory, "bad.state.manifest.json"))
        const integrity = yield* Effect.flip(StateFile.read(corrupted))
        const chain = yield* Effect.flip(StateFile.validate(file, { ...target, chainId: 1 }))
        const older = yield* Effect.flip(StateFile.validate(file, { ...target, anvil: "1.9.0" }))
        const reread = yield* StateFile.read(file.path)

        assert.strictEqual(integrity.reason._tag === "StateInvalid" && integrity.reason.field, "integrity")
        assert.strictEqual(chain.reason._tag === "StateInvalid" && chain.reason.field, "chain")
        assert.strictEqual(older.reason._tag === "StateInvalid" && older.reason.field, "version")
        assert.deepStrictEqual(yield* StateFile.validate(reread, target), reread)
      }).pipe(Effect.scoped))

    it.effect("load puts a state into a running chain, and prepare writes its JSON once", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Origin, "l1")
        const fs = yield* FileSystem.FileSystem
        const directory = yield* fs.makeTempDirectoryScoped()
        const file = yield* Effect.flatMap(StateFile.dump(l1), (d) => StateFile.write(d, { directory, name: "load" }))
        const [first, second] = yield* Effect.all([StateFile.prepare(file), StateFile.prepare(file)], {
          concurrency: 2
        }).pipe(Effect.provideService(Devnet.DataDir, directory))
        class Empty extends Devnet.make("empty").add({ l1: Chain.ethereum() }) {}
        const loadedCode = yield* Effect.gen(function*() {
          const chain = yield* Devnet.chain(Empty, "l1")
          yield* StateFile.load(file, chain)
          return yield* chain.use((client) => client.getCode({ address: addresses[3]! }))
        }).pipe(Effect.provide(Devnet.layer(Empty)))

        assert.strictEqual(first.loadStatePath, second.loadStatePath)
        assert.strictEqual(
          (yield* fs.readFileString(first.loadStatePath)).length,
          file.manifest.bytes
        )
        assert.strictEqual(loadedCode, code(3))
      }).pipe(Effect.scoped))

    it.effect("prepare replaces a file under its hash whose contents do not have that hash", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Origin, "l1")
        const fs = yield* FileSystem.FileSystem
        const directory = yield* fs.makeTempDirectoryScoped()
        const file = yield* Effect.flatMap(
          StateFile.dump(l1),
          (d) => StateFile.write(d, { directory, name: "planted" })
        )
        // Another user (or a crashed write) left a file at the path the hash names.
        yield* fs.makeDirectory(`${directory}/state`, { recursive: true })
        yield* fs.writeFileString(`${directory}/state/${file.manifest.sha256}.json`, "{\"planted\":true}")
        const prepared = yield* StateFile.prepare(file).pipe(Effect.provideService(Devnet.DataDir, directory))

        assert.strictEqual((yield* fs.readFileString(prepared.loadStatePath)).length, file.manifest.bytes)
      }).pipe(Effect.scoped))
  })
})
