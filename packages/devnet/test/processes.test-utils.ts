import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Logs from "devnet/effect/Logs"
import * as Ports from "devnet/effect/Ports"
import type * as Readiness from "devnet/effect/Readiness"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Stream from "effect/Stream"
import * as path from "node:path"

/** The absolute path of a program in `test/fixtures/`. */
export const fixture = (name: string): string => path.join(import.meta.dirname, "fixtures", `${name}.fixture.ts`)

/**
 * Spawns a fixture program with this Node binary, owned by the current scope: closing the scope signals its process
 * group and kills it one second later if it is still running.
 */
export const spawnFixture = (name: string, args: ReadonlyArray<string> = []) =>
  ChildProcessSpawner.ChildProcessSpawner.use((spawner) =>
    spawner.spawn(
      ChildProcess.make(globalThis.process.execPath, [fixture(name), ...args], { forceKillAfter: "1 second" })
    )
  )

/** Spawns any binary, owned by the current scope, with the same kill policy as `spawnFixture`. */
export const spawn = (command: string, args: ReadonlyArray<string>) =>
  ChildProcessSpawner.ChildProcessSpawner.use((spawner) =>
    spawner.spawn(ChildProcess.make(command, args, { forceKillAfter: "1 second" }))
  )

/** Node's process services for tests that start real processes. */
export const provideNode = <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.provide(self, NodeServices.layer)

/** The anvil the tests run: `DEVNET_ANVIL_BINARY`, else the one on `PATH`. */
export const anvilBinary: string = globalThis.process.env["DEVNET_ANVIL_BINARY"] ?? "anvil"

/**
 * Starts a fixture program and describes it as a readiness target: its output pumped into logs, its `rpc`
 * endpoint read from its "Listening on" line, and its exit.
 */
export const fixtureTarget = Effect.fnUntraced(function*(name: string, args: ReadonlyArray<string> = []) {
  const logs = yield* Logs.make({ source: name })
  const child = yield* spawnFixture(name, args)
  yield* Effect.forkScoped(Logs.pump(logs, child.stdout, { stream: "stdout" }))
  yield* Effect.forkScoped(Logs.pump(logs, child.stderr, { stream: "stderr" }))

  const url = logs.lines.pipe(
    Stream.map((line) => Ports.parseListening(line.line)),
    Stream.filter(Option.isSome),
    Stream.runHead,
    Effect.map((found) => Ports.toUrl(Option.getOrThrow(Option.flatten(found)))),
    Effect.orDie
  )

  const target: Readiness.Target = {
    process: name,
    chain: undefined,
    logs,
    endpoint: () => url,
    exited: child.exitStatus.pipe(
      Effect.map((status) => ({
        pid: child.pid,
        exitCode: status._tag === "Exited" ? status.code : undefined,
        signal: status._tag === "Signaled" ? status.signal : undefined
      })),
      Effect.orDie
    )
  }
  return { child, logs, target, url }
})
