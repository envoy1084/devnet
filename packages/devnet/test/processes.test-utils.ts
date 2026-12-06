import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Effect from "effect/Effect"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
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
