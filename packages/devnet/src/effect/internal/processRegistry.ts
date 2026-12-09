/**
 * @since 0.0.1
 */
import * as Arr from "effect/Array"
import type * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"

import { ForceKillAfter } from "./processLaunch.ts"
import * as Session from "./session.ts"

const PidFile = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  session: Schema.String,
  ownerPid: Schema.Number,
  pid: Schema.Number,
  pgid: Schema.Number,
  binary: Schema.String,
  argv: Schema.Array(Schema.String),
  labels: Schema.Record(Schema.String, Schema.String),
  startedAt: Schema.Number
})

/**
 * What a pid file records. Arguments are the redacted rendering; environment values are never written.
 *
 * @internal
 */
export type Record = typeof PidFile.Type

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(PidFile))

/**
 * The outcome of a sweep: processes killed, pid files removed because their process was gone, and processes left
 * alone with the reason.
 *
 * @internal
 */
export interface SweepReport {
  readonly killed: ReadonlyArray<{ readonly pid: number; readonly name: string; readonly session: string }>
  readonly removed: ReadonlyArray<string>
  readonly skipped: ReadonlyArray<{
    readonly pid: number
    readonly reason: "OwnerAlive" | "CommandMismatch" | "InvalidRecord" | "UnsupportedPlatform"
  }>
}

/**
 * Whether a process exists: a signal 0 that fails with `EPERM` still means it exists, under another user.
 *
 * @internal
 */
export const exists = (pid: number): boolean => {
  try {
    globalThis.process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as { readonly code?: string }).code === "EPERM"
  }
}

const signalGroup = (pgid: number, signal: NodeJS.Signals) => {
  try {
    globalThis.process.kill(-pgid, signal)
  } catch {
    // The group is already gone.
  }
}

/**
 * Writes the pid file of a started process atomically and returns the effect that removes it, and the session
 * directory once it is empty.
 *
 * @internal
 */
export const register = Effect.fnUntraced(function*(options: {
  readonly name: string
  readonly chain: string | undefined
  readonly pid: number
  readonly binary: string
  readonly argv: ReadonlyArray<string>
  readonly labels: Readonly<globalThis.Record<string, string>> | undefined
}) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const session = Session.session()
  const root = yield* Session.stateDirectory
  const directory = path.join(root, "processes", session.id)
  const file = path.join(directory, `${options.name}-${options.pid}.json`)
  const startedAt = Date.now()
  const record: Record = {
    schemaVersion: 1,
    session: session.id,
    ownerPid: session.ownerPid,
    pid: options.pid,
    pgid: options.pid,
    binary: options.binary,
    argv: [...options.argv],
    labels: {
      "devnet.session": session.id,
      "devnet.owner-pid": String(session.ownerPid),
      "devnet.source": options.name,
      "devnet.chain": options.chain ?? "",
      "devnet.created": new Date(startedAt).toISOString(),
      ...options.labels
    },
    startedAt
  }

  yield* fs.makeDirectory(directory, { recursive: true })
  yield* fs.writeFileString(`${file}.tmp`, JSON.stringify(record, null, 2))
  yield* fs.rename(`${file}.tmp`, file)

  return fs.remove(file, { force: true }).pipe(
    Effect.andThen(Effect.ignore(fs.remove(directory))),
    Effect.ignore
  )
})

const commandOf = (spawner: ChildProcessSpawner.ChildProcessSpawner["Service"], pid: number) =>
  spawner.string(ChildProcess.make("ps", ["-o", "command=", "-p", String(pid)])).pipe(
    Effect.map((output) => output.trim()),
    Effect.orElseSucceed(() => "")
  )

// The swept process belongs to another program, so there is no exit to await; its liveness is checked on this
// interval until it exits or the force-kill delay passes.
const exitCheckInterval = "20 millis"

/**
 * Kills the processes whose owning program died without stopping them, and removes their pid files.
 *
 * @internal
 */
export const sweep: (options?: { readonly dryRun?: boolean | undefined }) => Effect.Effect<
  SweepReport,
  PlatformError.PlatformError | Config.ConfigError,
  FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
> = Effect.fnUntraced(function*(options) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const forceKillAfter = yield* ForceKillAfter
  const dryRun = options?.dryRun === true
  const root = path.join(yield* Session.stateDirectory, "processes")

  const killed: Array<SweepReport["killed"][number]> = []
  const removed: Array<string> = []
  const skipped: Array<SweepReport["skipped"][number]> = []
  if (!(yield* fs.exists(root))) return { killed, removed, skipped }

  const sessions = yield* fs.readDirectory(root)
  for (const session of sessions) {
    const directory = path.join(root, session)
    const files = Arr.filter(
      yield* Effect.orElseSucceed(fs.readDirectory(directory), () => []),
      (name) => name.endsWith(".json")
    )

    for (const name of files) {
      const file = path.join(directory, name)
      const record = yield* fs.readFileString(file).pipe(Effect.flatMap(decode), Effect.option)
      if (record._tag === "None") {
        if (!dryRun) yield* fs.remove(file, { force: true })
        removed.push(file)
        continue
      }

      const { binary, ownerPid, pgid, pid } = record.value
      if (globalThis.process.platform === "win32") {
        skipped.push({ pid, reason: "UnsupportedPlatform" })
        continue
      }
      // devnet writes records of processes that lead their own group and run an absolute binary: anything else (pid 1,
      // a group that is not the process's own, an empty binary) is not a record of ours, and signalling it could reach
      // processes that are not ours.
      if (pid <= 1 || pgid !== pid || !path.isAbsolute(binary)) {
        if (!dryRun) yield* fs.remove(file, { force: true })
        skipped.push({ pid, reason: "InvalidRecord" })
        continue
      }
      if (exists(ownerPid)) {
        skipped.push({ pid, reason: "OwnerAlive" })
        continue
      }
      if (!exists(pid)) {
        if (!dryRun) yield* fs.remove(file, { force: true })
        removed.push(file)
        continue
      }
      // The pid may have been reused by an unrelated process since the owner died.
      const command = yield* commandOf(spawner, pid)
      if (command !== binary && !command.startsWith(`${binary} `)) {
        if (!dryRun) yield* fs.remove(file, { force: true })
        skipped.push({ pid, reason: "CommandMismatch" })
        continue
      }

      killed.push({ pid, name: record.value.labels["devnet.source"] ?? name, session: record.value.session })
      if (dryRun) continue
      signalGroup(pgid, "SIGTERM")
      yield* Effect.sync(() => exists(pid)).pipe(
        Effect.repeat({ while: (alive) => alive, schedule: Schedule.spaced(exitCheckInterval) }),
        Effect.timeoutOption(forceKillAfter)
      )
      signalGroup(pgid, "SIGKILL")
      yield* fs.remove(file, { force: true })
    }

    if (!dryRun) yield* Effect.ignore(fs.remove(directory))
  }

  return { killed, removed, skipped }
})

/**
 * The supervisor's `onLaunched` hook that writes a pid file with services captured by a layer, and removes it after
 * the process stops. A pid file that cannot be written only costs `sweep` its record, so the failure is logged.
 *
 * @internal
 */
export const pidFileHook = (
  services: {
    readonly fs: FileSystem.FileSystem
    readonly path: Path.Path
    readonly stateDirectory: string | undefined
  },
  info: {
    readonly name: string
    readonly chain: string | undefined
    readonly binary: string
    readonly argv: ReadonlyArray<string>
    readonly labels: Readonly<globalThis.Record<string, string>> | undefined
  }
) =>
(raw: { readonly pid: number | undefined }): Effect.Effect<Effect.Effect<void>> =>
  raw.pid === undefined ? Effect.succeed(Effect.void) : register({ ...info, pid: raw.pid }).pipe(
    Effect.provideService(FileSystem.FileSystem, services.fs),
    Effect.provideService(Path.Path, services.path),
    Effect.provideService(Session.StateDirectory, services.stateDirectory),
    Effect.catchCause((cause) =>
      Effect.as(Effect.logWarning(`devnet: could not write the pid file of ${info.name}`, cause), Effect.void)
    )
  )
