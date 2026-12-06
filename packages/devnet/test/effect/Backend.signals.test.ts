import { assert, describe, it } from "@effect/vitest"
import * as Logs from "devnet/effect/Logs"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import type * as ChildProcess from "effect/process/ChildProcess"
import * as Stream from "effect/Stream"

import { isAlive, liveServices, spawnFixture } from "../processes.test-utils.ts"

// Runs the owner program under NodeRuntime.runMain, sends it `signal` once its anvil is ready, and reports what
// remains after the owner exits.
const stopOwner = Effect.fnUntraced(function*(signal: ChildProcess.Signal) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const directory = yield* fs.makeTempDirectoryScoped()
  const logs = yield* Logs.make({ source: "owner" })
  const owner = yield* spawnFixture("owner", ["--run-main"], { DEVNET_STATE_DIR: directory })
  yield* Effect.forkScoped(Logs.pump(logs, owner.stdout, { stream: "stdout" }))
  const anvil = yield* logs.lines.pipe(
    Stream.filter((line) => line.line.startsWith("anvil-pid ")),
    Stream.runHead,
    Effect.map((line) => Number(Option.getOrThrow(line).line.slice("anvil-pid ".length)))
  )

  yield* owner.kill({ killSignal: signal })
  yield* owner.exitStatus

  const sessions = path.join(directory, "processes")
  const remaining = (yield* fs.exists(sessions)) ? yield* fs.readDirectory(sessions) : []
  return { anvilAlive: isAlive(anvil), pidFiles: remaining }
})

describe("Backend signals", () => {
  it.live("SIGINT to an owner under NodeRuntime.runMain stops its anvil before the owner exits", () =>
    Effect.gen(function*() {
      const { anvilAlive, pidFiles } = yield* stopOwner("SIGINT")

      assert.isFalse(anvilAlive)
      assert.deepStrictEqual(pidFiles, [])
    }).pipe(Effect.scoped, Effect.provide(liveServices)))

  it.live("SIGTERM to an owner under NodeRuntime.runMain stops its anvil before the owner exits", () =>
    Effect.gen(function*() {
      const { anvilAlive, pidFiles } = yield* stopOwner("SIGTERM")

      assert.isFalse(anvilAlive)
      assert.deepStrictEqual(pidFiles, [])
    }).pipe(Effect.scoped, Effect.provide(liveServices)))
})
