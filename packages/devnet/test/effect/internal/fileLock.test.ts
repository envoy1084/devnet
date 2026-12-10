import * as NodeServices from "@effect/platform-node/NodeServices"
import { assert, describe, it } from "@effect/vitest"
import { acquire } from "devnet/effect/internal/fileLock"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"

describe("fileLock", () => {
  // Regression: an empty owner.json (its holder is still writing it) made `acquire` die on JSON.parse.
  it.live("waits on a lock whose owner file is still empty, and takes it once the holder lets go", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const lock = `${yield* fs.makeTempDirectoryScoped()}/lock`
      yield* fs.makeDirectory(lock)
      yield* fs.writeFileString(`${lock}/owner.json`, "")

      const waiting = yield* Effect.forkChild(Effect.scoped(acquire(lock)))
      yield* fs.remove(lock, { recursive: true })
      const exit = yield* Fiber.await(waiting)

      assert.strictEqual(exit._tag, "Success")
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)))
})
