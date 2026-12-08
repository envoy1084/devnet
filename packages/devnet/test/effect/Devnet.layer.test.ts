import { assert, describe, it, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { StartupObserver } from "devnet/effect/internal/startup"
import * as Isolation from "devnet/effect/Isolation"
import * as SetupModule from "devnet/effect/SetupModule"
import * as Sidecar from "devnet/effect/Sidecar"
import * as Source from "devnet/effect/Source"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import * as net from "node:net"

import { anvilServices } from "../anvil.test-utils.ts"
import { sidecar } from "../fixtures/sidecarModule.fixture.ts"
import { status } from "../http.test-utils.ts"

const services = Layer.provideMerge(Sidecar.layerProcess, anvilServices)

// Startup and teardown events, as "begin chain:l1", "end chain:l1", "stop chain:l1".
const recorder = () => {
  const events: Array<string> = []
  const observe = Layer.succeed(
    StartupObserver,
    (event) => Effect.sync(() => void events.push(`${event.phase} ${event.node}`))
  )
  return { events, observe, at: (event: string) => events.indexOf(event) }
}

// The command lines of running processes that mention `text`.
const processesMentioning = (text: string) =>
  ChildProcessSpawner.ChildProcessSpawner.use((spawner) =>
    Effect.scoped(Effect.gen(function*() {
      const child = yield* spawner.spawn(ChildProcess.make("ps", ["-ax", "-o", "command="]))
      const output = yield* Stream.mkString(Stream.decodeText(child.stdout))
      return output.split("\n").filter((line) => line.includes(text))
    }))
  ).pipe(Effect.orDie)

// A free local port nothing listens on, so a fork of it fails.
const closedPort = Effect.callback<number>((resume) => {
  const server = net.createServer().listen({ host: "127.0.0.1", port: 0 }, () => {
    const { port } = server.address() as net.AddressInfo
    server.close(() => resume(Effect.succeed(port)))
  })
})

class Local extends Devnet.make("local")
  .add({
    l1: Chain.ethereum(),
    op: Chain.opStack({ parent: "l1" }),
    app: Chain.base({ parent: "l1" }),
    t: Chain.tempo()
  })
  .enable(sidecar({ chains: ["op"] }))
{}

const startup = recorder()
const LocalLive = Devnet.layer(Local).pipe(Layer.provide(services), Layer.provide(startup.observe))

describe("Devnet.layer", () => {
  layer(LocalLive, { timeout: "60 seconds", excludeTestServices: true })((it) => {
    it.effect("starts every chain, reachable by key and at the top level", () =>
      Effect.gen(function*() {
        const devnet = yield* Devnet.tag(Local)
        const l1 = yield* Devnet.chain(Local, "l1")
        const op = yield* Devnet.chain(Local, "op")
        const ids = yield* Effect.forEach(
          [l1, op, devnet.app, devnet.t],
          (chain) => chain.use((client) => client.getChainId())
        )

        assert.deepStrictEqual(ids, [31337, 31338, 31339, 31340])
        assert.strictEqual(devnet.op, devnet.chains.op)
        assert.strictEqual(op, devnet.op)
        assert.strictEqual(op.chain.sourceId, l1.chainId)
        assert.strictEqual(op.parent, "l1")
        assert.deepStrictEqual(Object.values(yield* devnet.status).map((s) => s._tag), [
          "Running",
          "Running",
          "Running",
          "Running"
        ])
        assert.deepStrictEqual(devnet.toJSON(), {
          _id: "Devnet.Handle",
          identifier: "local",
          chains: ["l1", "op", "app", "t"]
        })
      }))

    it.effect("starts children after their parent, and siblings together", () =>
      Effect.sync(() => {
        const { at } = startup
        const siblingsBegun = Math.max(at("begin chain:op"), at("begin chain:app"))
        const siblingsEnded = Math.min(at("end chain:op"), at("end chain:app"))

        assert.isAbove(at("begin chain:op"), at("end chain:l1"))
        assert.isAbove(at("begin chain:app"), at("end chain:l1"))
        assert.isBelow(siblingsBegun, siblingsEnded)
        assert.isBelow(at("begin chain:t"), at("end chain:l1"))
        assert.isAbove(at("begin module:sidecar"), at("end chain:op"))
      }))

    it.effect("puts a module's fields on its chains only, and registers its participant", () =>
      Effect.gen(function*() {
        const devnet = yield* Devnet.tag(Local)
        const registry = yield* Isolation.registry(Local)
        const participants = (yield* registry.participants).map((p) => p.identifier)

        assert.strictEqual(yield* status(devnet.op.sidecar.url, "/health"), 200)
        assert.isFalse("sidecar" in devnet.l1)
        assert.deepStrictEqual(participants, ["chain/l1", "chain/op", "chain/app", "chain/t", "module/op/sidecar"])
      }))
  })

  it.live("stops modules before chains, and children before parents", () =>
    Effect.gen(function*() {
      const { at, observe } = recorder()
      class Small extends Devnet.make("small")
        .add({ l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) })
        .enable(sidecar({ chains: ["op"] }))
      {}
      yield* Effect.scoped(Layer.build(Devnet.layer(Small).pipe(Layer.provide(observe))))

      assert.isBelow(at("stop module:sidecar"), at("stop chain:op"))
      assert.isBelow(at("stop chain:op"), at("stop chain:l1"))
    }).pipe(Effect.provide(services)))

  it.live("a failing chain fails the layer and leaves no process behind", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const dataDir = yield* fs.makeTempDirectoryScoped()
      const port = yield* closedPort
      class Broken extends Devnet.make("broken").add({
        l1: Chain.ethereum(),
        op: Chain.opStack({ parent: "l1" }),
        main: Chain.ethereum({ source: Source.fork({ url: `http://127.0.0.1:${port}` }) })
      }) {}
      const error = yield* Effect.flip(Effect.scoped(Layer.build(Devnet.layer(Broken)))).pipe(
        Effect.provideService(Devnet.DataDir, dataDir)
      )

      assert.strictEqual(error.reason._tag, "ForkUnavailable")
      assert.deepStrictEqual(yield* processesMentioning(dataDir), [])
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("a failing module fails the layer with ModuleFailed and stops its chains", () =>
    Effect.gen(function*() {
      const { at, observe } = recorder()
      class Failing extends Devnet.make("failing").add({ l1: Chain.ethereum() }).enable(
        sidecar({ chains: ["l1"], fail: true })
      ) {}
      const error = yield* Effect.flip(Effect.scoped(Layer.build(Devnet.layer(Failing).pipe(Layer.provide(observe)))))

      assert.strictEqual(error.reason._tag, "ModuleFailed")
      assert.include(error.message, "sidecar")
      assert.isAtLeast(at("stop chain:l1"), 0)
    }).pipe(Effect.provide(services)))

  it.live("one layer value is one devnet; Layer.fresh makes another", () =>
    Effect.gen(function*() {
      class One extends Devnet.make("one").add({ l1: Chain.ethereum() }) {}
      const live = Devnet.layer(One)
      const instanceId = Effect.flatMap(Devnet.chain(One, "l1"), (l1) => l1.use((client) => client.devnet.metadata()))
        .pipe(Effect.map((metadata) => metadata.instanceId))
      const [first, second] = yield* Effect.all([instanceId, instanceId]).pipe(Effect.provide(live))
      const [fresh, other] = yield* Effect.all([
        instanceId.pipe(Effect.provide(Layer.fresh(live))),
        instanceId.pipe(Effect.provide(Layer.fresh(live)))
      ])

      assert.strictEqual(first, second)
      assert.notStrictEqual(fresh, other)
    }).pipe(Effect.provide(services)))

  it.live("runs OnReady hooks after startup and after each restart", () =>
    Effect.gen(function*() {
      class Ready extends Devnet.make("ready").add({ l1: Chain.ethereum() }) {}
      const runs = yield* Queue.unbounded<number>()
      let count = 0
      const hook: Isolation.OnReadyHook = () => Effect.suspend(() => Queue.offer(runs, ++count)).pipe(Effect.asVoid)
      yield* Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Ready, "l1")
        const afterStartup = yield* Queue.take(runs)
        yield* l1.restart
        const afterRestart = yield* Queue.take(runs)

        assert.deepStrictEqual([afterStartup, afterRestart], [1, 2])
      }).pipe(Effect.provide(Devnet.layer(Ready)), Effect.provideService(Isolation.OnReady, [hook]))
    }).pipe(Effect.provide(services)))

  it.live("setup modules are refused until they are supported", () =>
    Effect.gen(function*() {
      const tokens = SetupModule.define()({
        name: "tokens",
        identifier: "test/tokens",
        version: "1",
        setup: () => Effect.succeed({})
      })
      class WithSetup extends Devnet.make("setup").add({ l1: Chain.ethereum() }).enable(tokens({ chains: ["l1"] })) {}
      const error = yield* Effect.flip(Effect.scoped(Layer.build(Devnet.layer(WithSetup))))

      assert.strictEqual(error.reason._tag, "Unsupported")
      assert.include(error.message, "tokens")
    }).pipe(Effect.provide(services)))
})
