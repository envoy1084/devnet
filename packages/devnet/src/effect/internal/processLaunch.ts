/**
 * @since 0.0.1
 */
import * as Context from "effect/Context"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import type * as Redacted from "effect/Redacted"
import type * as Scope from "effect/Scope"

import type { Raw } from "../Backend.ts"
import type * as DevnetError from "../DevnetError.ts"
import type * as Readiness from "../Readiness.ts"
import { fromPlatformError } from "./platformError.ts"

/** @internal */
export const ForceKillAfter: Context.Reference<Duration.Input> = Context.Reference<Duration.Input>(
  "devnet/Backend/ForceKillAfter",
  { defaultValue: () => "5 seconds" }
)

/**
 * Resident set size of a process in bytes, read with `ps` on macOS and Linux; none elsewhere or when the process is
 * gone.
 *
 * @internal
 */
export const residentMemory = (
  spawner: ChildProcessSpawner.ChildProcessSpawner["Service"],
  pid: number
): Effect.Effect<Option.Option<number>> => {
  if (globalThis.process.platform === "win32") return Effect.succeed(Option.none())
  return spawner.string(ChildProcess.make("ps", ["-o", "rss=", "-p", String(pid)])).pipe(
    Effect.map((output) => {
      const kib = Number.parseInt(output.trim(), 10)
      return Number.isFinite(kib) && kib > 0 ? Option.some(kib * 1024) : Option.none()
    }),
    Effect.orElseSucceed(() => Option.none<number>())
  )
}

/**
 * Spawns a process in its own process group, owned by the current scope: closing the scope sends `SIGTERM` to the
 * group and `SIGKILL` after `ForceKillAfter`. The child inherits the environment, with `env` on top.
 *
 * @internal
 */
export const launch: (options: {
  readonly name: string
  readonly chain?: string | undefined
  readonly command: string
  readonly args: ReadonlyArray<string | Redacted.Redacted<string>>
  readonly env?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
  readonly cwd?: string | undefined
}) => Effect.Effect<Raw, DevnetError.DevnetError, ChildProcessSpawner.ChildProcessSpawner | Scope.Scope> = Effect
  .fnUntraced(function*(options) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const forceKillAfter = yield* ForceKillAfter

    const handle = yield* spawner.spawn(
      ChildProcess.make(options.command, [...options.args], {
        extendEnv: true,
        env: options.env === undefined ? undefined : { ...options.env },
        cwd: options.cwd,
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
        killSignal: "SIGTERM",
        forceKillAfter
      })
    ).pipe(
      Effect.mapError((error) =>
        fromPlatformError(error, {
          module: "Backend",
          method: "start",
          binary: options.name,
          path: options.command,
          chain: options.chain
        })
      )
    )

    const pid = Number(handle.pid)
    return {
      pid,
      stdout: handle.stdout,
      stderr: handle.stderr,
      exit: handle.exitStatus.pipe(
        Effect.map((status): Readiness.Exited => ({
          pid,
          exitCode: status._tag === "Exited" ? Number(status.code) : undefined,
          signal: status._tag === "Signaled" ? status.signal : undefined
        })),
        Effect.orElseSucceed((): Readiness.Exited => ({ pid, exitCode: undefined, signal: undefined }))
      ),
      isRunning: Effect.orElseSucceed(handle.isRunning, () => false),
      memory: residentMemory(spawner, pid)
    }
  })
