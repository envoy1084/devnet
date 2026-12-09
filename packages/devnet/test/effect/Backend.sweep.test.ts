import { assert, describe, it } from "@effect/vitest"
import * as Backend from "devnet/effect/Backend"
import * as Logs from "devnet/effect/Logs"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Redacted from "effect/Redacted"
import * as Stream from "effect/Stream"

import {
  fixtureBackend,
  fixtureSpec,
  installedAnvil,
  isAlive,
  liveServices,
  spawnFixture
} from "../processes.test-utils.ts"

const fixtures = Layer.provideMerge(fixtureBackend, liveServices)

// A fresh state directory per test, so sweeps only see this test's pid files.
const withStateDirectory = Effect.fnUntraced(function*<A, E, R>(f: (directory: string) => Effect.Effect<A, E, R>) {
  const fs = yield* FileSystem.FileSystem
  const directory = yield* fs.makeTempDirectoryScoped()
  return yield* f(directory).pipe(Effect.provideService(Backend.StateDirectory, directory))
})

const pidFiles = Effect.fnUntraced(function*(directory: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = path.join(directory, "processes")
  if (!(yield* fs.exists(root))) return []
  const sessions = yield* fs.readDirectory(root)
  const files = yield* Effect.forEach(
    sessions,
    (session) =>
      Effect.map(
        fs.readDirectory(path.join(root, session)),
        (names) => names.map((name) => path.join(root, session, name))
      )
  )
  return files.flat()
})

// The pid of a program that has already exited.
const deadPid = Effect.scoped(
  Effect.flatMap(spawnFixture("printLines", ["0"]), (child) => Effect.as(child.exitCode, Number(child.pid)))
)

// Starts the owner program, waits for its anvil, then kills the owner alone with SIGKILL, so its anvil is orphaned.
const orphanAnvil = Effect.fnUntraced(function*(directory: string) {
  const logs = yield* Logs.make({ source: "owner" })
  const owner = yield* spawnFixture("owner", [], { DEVNET_STATE_DIR: directory })
  yield* Effect.forkScoped(Logs.pump(logs, owner.stdout, { stream: "stdout" }))
  const anvil = yield* logs.lines.pipe(
    Stream.filter((line) => line.line.startsWith("anvil-pid ")),
    Stream.runHead,
    Effect.map((line) => Number(Option.getOrThrow(line).line.slice("anvil-pid ".length)))
  )
  yield* owner.kill({ killSignal: "SIGKILL" })
  yield* owner.exitStatus
  return anvil
})

describe("Backend.sweep", () => {
  it.live("writes a labelled pid file while running and removes it at scope close", () =>
    withStateDirectory((directory) =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const backend = yield* Backend.Backend

        const [files, record] = yield* Effect.scoped(Effect.gen(function*() {
          const node = yield* backend.start(
            yield* fixtureSpec("rpcServer", [], { labels: { "test.case": "pid-file" } })
          )
          const files = yield* pidFiles(directory)
          const record = JSON.parse(yield* fs.readFileString(files[0]!))
          assert.strictEqual(record.pid, node.pid)
          return [files, record] as const
        }))

        assert.strictEqual(files.length, 1)
        assert.match(files[0]!, /rpcServer-\d+\.json$/)
        assert.strictEqual(record.schemaVersion, 1)
        assert.strictEqual(record.ownerPid, globalThis.process.pid)
        assert.strictEqual(record.labels["devnet.source"], "rpcServer")
        assert.strictEqual(record.labels["devnet.chain"], "test")
        assert.strictEqual(record.labels["test.case"], "pid-file")
        assert.deepStrictEqual(yield* pidFiles(directory), [])
      })
    ).pipe(Effect.scoped, Effect.provide(fixtures)))

  it.live("never writes Redacted arguments or environment values", () =>
    withStateDirectory((directory) =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const backend = yield* Backend.Backend
        const spec = yield* fixtureSpec("printEnv", [Redacted.make("argument-s3cr3t")], {
          env: { DEVNET_TEST_VALUE: Redacted.make("env-s3cr3t") }
        })

        const contents = yield* Effect.scoped(Effect.gen(function*() {
          yield* backend.start(spec)
          return yield* fs.readFileString((yield* pidFiles(directory))[0]!)
        }))

        assert.notInclude(contents, "s3cr3t")
        assert.include(contents, "<redacted>")
      })
    ).pipe(Effect.scoped, Effect.provide(fixtures)))

  it.live("kills processes whose owner died, after a dry run that only reports them", () =>
    withStateDirectory((directory) =>
      Effect.gen(function*() {
        const anvil = yield* orphanAnvil(directory)
        const aliveAfterOwnerDied = isAlive(anvil)

        const dryRun = yield* Backend.sweep({ dryRun: true })
        const aliveAfterDryRun = isAlive(anvil)
        const report = yield* Backend.sweep()

        assert.isTrue(aliveAfterOwnerDied)
        assert.deepStrictEqual(dryRun.killed.map((entry) => entry.pid), [anvil])
        assert.isTrue(aliveAfterDryRun)
        assert.deepStrictEqual(report.killed.map((entry) => [entry.pid, entry.name]), [[anvil, "anvil"]])
        assert.isFalse(isAlive(anvil))
        assert.deepStrictEqual(yield* pidFiles(directory), [])
      })
    ).pipe(Effect.scoped, Effect.provide(liveServices)))

  it.live("leaves the processes of a live owner alone", () =>
    withStateDirectory(() =>
      Effect.gen(function*() {
        const backend = yield* Backend.Backend
        const node = yield* backend.start(yield* fixtureSpec("rpcServer"))

        const report = yield* Backend.sweep()

        assert.deepStrictEqual(report.skipped, [{ pid: node.pid!, reason: "OwnerAlive" }])
        assert.isTrue(isAlive(node.pid!))
      })
    ).pipe(Effect.scoped, Effect.provide(fixtures)))

  it.live("removes pid files of processes that already exited", () =>
    withStateDirectory((directory) =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const pid = yield* deadPid
        const session = path.join(directory, "processes", "gone-session")
        yield* fs.makeDirectory(session, { recursive: true })
        yield* fs.writeFileString(
          path.join(session, `anvil-${pid}.json`),
          JSON.stringify({
            schemaVersion: 1,
            session: "gone-session",
            ownerPid: pid,
            pid,
            pgid: pid,
            binary: (yield* installedAnvil).path,
            argv: [],
            labels: {},
            startedAt: 0
          })
        )

        const report = yield* Backend.sweep()

        assert.deepStrictEqual(report.removed, [path.join(session, `anvil-${pid}.json`)])
        assert.isFalse(yield* fs.exists(session))
      })
    ).pipe(Effect.scoped, Effect.provide(liveServices)))

  it.live("refuses a pid whose command line does not match the recorded binary", () =>
    withStateDirectory((directory) =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const owner = yield* deadPid
        const self = globalThis.process.pid
        const session = path.join(directory, "processes", "reused-session")
        yield* fs.makeDirectory(session, { recursive: true })
        yield* fs.writeFileString(
          path.join(session, `anvil-${self}.json`),
          JSON.stringify({
            schemaVersion: 1,
            session: "reused-session",
            ownerPid: owner,
            pid: self,
            pgid: self,
            binary: "/nonexistent/anvil",
            argv: [],
            labels: {},
            startedAt: 0
          })
        )

        const report = yield* Backend.sweep()

        assert.deepStrictEqual(report.skipped, [{ pid: self, reason: "CommandMismatch" }])
        assert.deepStrictEqual(report.killed, [])
      })
    ).pipe(Effect.scoped, Effect.provide(liveServices)))

  it.effect("never signals a record devnet could not have written", () =>
    withStateDirectory((directory) =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const owner = yield* deadPid
        const session = path.join(directory, "processes", "planted-session")
        yield* fs.makeDirectory(session, { recursive: true })
        // pid 1's group with an empty binary: signalling it would reach every process of this user.
        yield* fs.writeFileString(
          path.join(session, "anvil-1.json"),
          JSON.stringify({
            schemaVersion: 1,
            session: "planted-session",
            ownerPid: owner,
            pid: 1,
            pgid: 1,
            binary: "",
            argv: [],
            labels: {},
            startedAt: 0
          })
        )

        const report = yield* Backend.sweep()

        assert.deepStrictEqual(report.skipped, [{ pid: 1, reason: "InvalidRecord" }])
        assert.deepStrictEqual(report.killed, [])
        assert.deepStrictEqual(yield* pidFiles(directory), [])
      })
    ).pipe(Effect.scoped, Effect.provide(liveServices)))
})
