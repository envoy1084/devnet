/**
 * @since 0.0.1
 */
import * as Config from "effect/Config"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type * as Path from "effect/Path"

import { ensurePrivateDirectory, userTempDirectory } from "./privateDirectory.ts"

/**
 * The run of the program that owns devnet processes: its id names the pid-file directory and labels every process.
 *
 * @internal
 */
export interface Session {
  readonly id: string
  readonly ownerPid: number
  readonly startedAt: number
}

let current: Session | undefined

/**
 * This program's session, created on first use rather than at import.
 *
 * @internal
 */
export const session = (): Session => {
  if (current === undefined) {
    const suffix = Array.from(crypto.getRandomValues(new Uint8Array(4)), (byte) => byte.toString(16).padStart(2, "0"))
      .join("")
    current = { id: `${globalThis.process.pid}-${suffix}`, ownerPid: globalThis.process.pid, startedAt: Date.now() }
  }
  return current
}

/** @internal */
export const StateDirectory: Context.Reference<string | undefined> = Context.Reference<string | undefined>(
  "devnet/Backend/StateDirectory",
  { defaultValue: () => undefined }
)

/** @internal */
export const SweepOnStart: Context.Reference<boolean> = Context.Reference<boolean>("devnet/Backend/SweepOnStart", {
  defaultValue: () => true
})

/**
 * The directory that holds pid files: `StateDirectory`, else `DEVNET_STATE_DIR`, else `<tmpdir>/devnet-<uid>`.
 *
 * @internal
 */
export const stateDirectory: Effect.Effect<string, Config.ConfigError, Path.Path> = Effect.gen(function*() {
  const configured = yield* StateDirectory
  if (configured !== undefined) return configured
  const fromEnv = yield* Config.option(Config.String("DEVNET_STATE_DIR"))
  if (Option.isSome(fromEnv)) return fromEnv.value
  // Shared temp directory: pid files there decide what the sweep kills, so the directory must be this user's alone.
  return yield* Effect.sync(() => ensurePrivateDirectory(userTempDirectory("devnet-state")))
})
