import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as Module from "devnet/effect/Module"
import * as SetupModule from "devnet/effect/SetupModule"
import * as Snapshot from "devnet/effect/Snapshot"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import { parseEther } from "viem"

import { anvilServices } from "../anvil.test-utils.ts"
import { eventsAbi, eventsBytecode } from "../fixtures/contracts/events.ts"

const keyless = "0x000000000000000000000000000000000000dEaD"

const seeded = "0x000000000000000000000000000000000000c0de"

// Code on l1 before the baseline, so a copy started from the baseline can be told from a fresh chain.
const seed = Module.define()({
  name: "seed",
  start: (context) =>
    context.chain("l1").use((client) => client.setCode({ address: seeded, bytecode: "0x60016001" })).pipe(Effect.as({}))
})

class Shared extends Devnet.make("isolation").add({ l1: Chain.ethereum() }).enable(seed({ chains: ["l1"] })) {}

const emitter = SetupModule.make({
  name: "emitter",
  chains: ["l1"],
  setup: Effect.fnUntraced(function*(ctx: SetupModule.Context<{}>) {
    const events = yield* ctx.deploy({ label: "events", abi: eventsAbi, bytecode: eventsBytecode })
    yield* ctx.write(events, "emitAll", [])
    return { events }
  })
})

class History extends Devnet.make("isolation-history", { cache: { kind: "full" } })
  .add({ l1: Chain.ethereum() })
  .enable(emitter)
{}

const balanceOf = (chain: Chain.Handle) => chain.use((client) => client.getBalance({ address: keyless }))
const instanceOf = (chain: Chain.Handle) =>
  Effect.map(chain.use((client) => client.devnet.metadata()), (metadata) => metadata.instanceId)

describe("Devnet.layerIsolated", () => {
  layer(Layer.provideMerge(Devnet.layer(Shared), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("gives a private devnet whose changes and the shared one's do not mix", () =>
        Effect.gen(function*() {
          const shared = yield* Devnet.chain(Shared, "l1")
          const manifest = yield* Devnet.describe(Shared)
          yield* shared.setBalance({ address: keyless, value: parseEther("1") })

          const isolated = yield* Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Shared, "l1")
            const before = yield* balanceOf(l1)
            yield* l1.setBalance({ address: keyless, value: parseEther("7") })
            return { rpcUrl: l1.rpcUrl, instanceId: yield* instanceOf(l1), before }
          }).pipe(Effect.provide(Devnet.layerIsolated(Shared, manifest)))

          assert.notStrictEqual(isolated.rpcUrl, shared.rpcUrl)
          assert.notStrictEqual(isolated.instanceId, yield* instanceOf(shared))
          assert.strictEqual(isolated.before, BigInt(0))
          assert.strictEqual(yield* balanceOf(shared), parseEther("1"))
          assert.strictEqual((yield* shared.status)._tag, "Running")
        }))

      it.effect("starts from the original's baseline, not from what happened after it", () =>
        Effect.gen(function*() {
          const shared = yield* Devnet.chain(Shared, "l1")
          const baseline = yield* shared.use((client) => client.getBlock())
          yield* shared.mine({ blocks: 3 })
          yield* shared.setBalance({ address: keyless, value: parseEther("4") })
          const manifest = yield* Devnet.describe(Shared)
          const again = yield* Devnet.describe(Shared)
          const fs = yield* FileSystem.FileSystem
          const written = yield* fs.stat(manifest.chains["l1"]!.state!)

          const copy = yield* Effect.gen(function*() {
            const l1 = yield* Devnet.chain(Shared, "l1")
            return {
              code: yield* l1.use((client) => client.getCode({ address: seeded })),
              head: yield* l1.use((client) => client.getBlock()),
              balance: yield* balanceOf(l1)
            }
          }).pipe(Effect.provide(Devnet.layerIsolated(Shared, manifest)))

          assert.strictEqual(copy.code, "0x60016001")
          assert.strictEqual(copy.head.number, baseline.number)
          assert.strictEqual(copy.head.timestamp, baseline.timestamp)
          assert.strictEqual(copy.balance, BigInt(0))
          assert.strictEqual(again.chains["l1"]!.state, manifest.chains["l1"]!.state)
          assert.deepStrictEqual((yield* fs.stat(again.chains["l1"]!.state!)).mtime, written.mtime)
          yield* Snapshot.reset(Shared)
        }))

      it.effect("a manifest from another declaration is a defect", () =>
        Effect.gen(function*() {
          const manifest = yield* Devnet.describe(Shared)
          class Other extends Devnet.make("isolation").add({ l1: Chain.ethereum({ hardfork: "cancun" }) }) {}
          const exit = yield* Effect.exit(Effect.scoped(Layer.build(Devnet.layerIsolated(Other, manifest))))

          assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause))
        }))
    }
  )

  layer(Layer.provideMerge(Devnet.layer(History), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("a copy of a devnet with a full cache keeps the setup's logs", () =>
        Effect.gen(function*() {
          const manifest = yield* Devnet.describe(History)

          const logs = yield* Effect.gen(function*() {
            const l1 = yield* Devnet.chain(History, "l1")
            return yield* l1.use((client) => client.getLogs({ fromBlock: BigInt(0), toBlock: "latest" }))
          }).pipe(Effect.provide(Devnet.layerIsolated(History, manifest)))

          // One `emitAll`: four events.
          assert.strictEqual(logs.length, 4)
        }))
    }
  )
})
