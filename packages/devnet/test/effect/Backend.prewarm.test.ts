import { assert, describe, it } from "@effect/vitest"
import * as Backend from "devnet/effect/Backend"
import * as Readiness from "devnet/effect/Readiness"
import * as ResourceBudget from "devnet/effect/ResourceBudget"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Scope from "effect/Scope"

import { installedAnvil, isAlive, liveServices } from "../processes.test-utils.ts"

const services = Layer.provideMerge(Backend.layerProcess, liveServices)

const anvilSpec = Effect.map(installedAnvil, (binary): Backend.Spec => ({
  engine: "anvil",
  name: "anvil",
  chain: "l1",
  binary,
  args: ["--port", "0", "--host", "127.0.0.1", "--threads", "1"],
  port: { _tag: "Discover" },
  readiness: Readiness.all(Readiness.logLine(/^Listening on /), Readiness.rpc())
}))

const chainId = (url: string) =>
  Effect.promise(() =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] })
    }).then((response) => response.json() as Promise<{ readonly result: string }>)
  )

// The pids recorded in pid files under a state directory.
const recordedPids = Effect.fnUntraced(function*(directory: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = path.join(directory, "processes")
  if (!(yield* fs.exists(root))) return []
  const pids: Array<number> = []
  for (const session of yield* fs.readDirectory(root)) {
    for (const name of yield* fs.readDirectory(path.join(root, session))) {
      pids.push(JSON.parse(yield* fs.readFileString(path.join(root, session, name))).pid)
    }
  }
  return pids
})

describe("Backend.prewarm", () => {
  it.live("starts size nodes that are ready before take", () =>
    Effect.gen(function*() {
      const pool = yield* Backend.prewarm(yield* anvilSpec, { size: 2 })

      yield* pool.filled
      const readyBeforeTake = yield* pool.ready
      const node = yield* pool.take

      assert.strictEqual(readyBeforeTake, 2)
      assert.strictEqual((yield* chainId(node.rpcUrl)).result, "0x7a69")
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("take transfers each node to its taker's scope", () =>
    Effect.gen(function*() {
      const pool = yield* Backend.prewarm(yield* anvilSpec, { size: 2, refill: false })
      const first = yield* Scope.make()
      const second = yield* Scope.make()

      const a = yield* Scope.provide(first)(pool.take)
      const b = yield* Scope.provide(second)(pool.take)
      yield* Scope.close(first, Exit.void)

      assert.isFalse(isAlive(a.pid!))
      assert.isTrue(isAlive(b.pid!))
      yield* Scope.close(second, Exit.void)
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("refill replaces a taken node", () =>
    Effect.gen(function*() {
      const pool = yield* Backend.prewarm(yield* anvilSpec, { size: 1 })

      const first = yield* pool.take
      const replacement = yield* pool.take

      assert.notStrictEqual(replacement.pid, first.pid)
      assert.isTrue(isAlive(replacement.pid!))
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("a failed start surfaces on the next take", () =>
    Effect.gen(function*() {
      const spec = yield* anvilSpec
      const pool = yield* Backend.prewarm({ ...spec, binary: { ...spec.binary, path: "/nonexistent/anvil" } }, {
        size: 1,
        refill: false
      })

      const error = yield* Effect.flip(pool.take)

      assert.strictEqual(error.reason._tag, "BinaryNotFound")
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("closing the pool stops the nodes nobody took", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped()
      const spec = yield* anvilSpec

      const pids = yield* Effect.scoped(Effect.gen(function*() {
        const pool = yield* Backend.prewarm(spec, { size: 2 })
        yield* pool.filled
        return yield* recordedPids(directory)
      })).pipe(Effect.provideService(Backend.StateDirectory, directory))

      assert.strictEqual(pids.length, 2)
      for (const pid of pids) assert.isFalse(isAlive(pid))
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("respects the resource budget", () =>
    Effect.gen(function*() {
      const budget = yield* ResourceBudget.ResourceBudget
      const pool = yield* Backend.prewarm(yield* anvilSpec, { size: 4, refill: false })
      const takers = yield* Scope.make()

      yield* Scope.provide(takers)(Effect.all([pool.take, pool.take]))
      const availableWhileTwoRun = yield* budget.available
      const readyWhileFull = yield* pool.ready
      yield* Scope.close(takers, Exit.void)
      const [c, d] = yield* Effect.all([pool.take, pool.take])

      assert.strictEqual(availableWhileTwoRun, 0)
      assert.strictEqual(readyWhileFull, 0)
      assert.notStrictEqual(c.pid, d.pid)
    }).pipe(Effect.scoped, Effect.provide(services), Effect.provide(ResourceBudget.layer({ capacity: 2 }))))
})
