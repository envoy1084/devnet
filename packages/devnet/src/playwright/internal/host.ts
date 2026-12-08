/**
 * Playwright's global setup: the session's slots started once in the runner's main process, the descriptor written
 * to a file whose path workers read from the environment, and the teardown that stops everything.
 *
 * @since 0.0.1
 */
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as ManagedRuntime from "effect/ManagedRuntime"
import * as Scope from "effect/Scope"
import * as Fs from "node:fs"
import * as Path from "node:path"

import type * as Devnet from "../../effect/Devnet.ts"
import { startSession } from "../../internal/testing/session.ts"
import { nodePlatform } from "../../promise/internal/platform.ts"

/**
 * The environment variable holding the descriptor file's path; set in global setup, inherited by workers.
 *
 * @internal
 */
export const descriptorVariable = "DEVNET_PLAYWRIGHT_DESCRIPTOR"

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Starts `slots` slots and publishes the descriptor; resolves to the teardown.
 *
 * @internal
 */
export const startHost = async (devnet: Devnet.Devnet.Any, options: {
  readonly slots: number
  readonly logsDir: string
  readonly startupTimeout: number
}): Promise<() => Promise<void>> => {
  const runtime = ManagedRuntime.make(nodePlatform)
  const scope = await runtime.runPromise(Scope.make())
  const close = async () => {
    await runtime.runPromise(Scope.close(scope, Exit.void))
    await runtime.dispose()
  }
  const session = await runtime.runPromise(
    startSession(devnet, { slots: options.slots, logsDir: options.logsDir }).pipe(
      Effect.timeoutOrElse({
        duration: Duration.millis(options.startupTimeout),
        orElse: () => Effect.die(new Error(`the devnet slots did not start within ${options.startupTimeout} ms`))
      }),
      Scope.provide(scope)
    ) as Effect.Effect<Effect.Success<ReturnType<typeof startSession>>, unknown>
  ).catch(async (error: unknown) => {
    await close()
    throw new Error(`devnet: the global setup could not start ${options.slots} slot(s): ${message(error)}`)
  })
  const descriptor = session.descriptor()
  const sessionDir = Path.join(options.logsDir, descriptor.session)
  const file = Path.join(sessionDir, "descriptor.json")
  Fs.mkdirSync(sessionDir, { recursive: true })
  Fs.writeFileSync(file, JSON.stringify(descriptor), { mode: 0o600 })
  process.env[descriptorVariable] = file
  return async () => {
    delete process.env[descriptorVariable]
    await close()
    Fs.rmSync(sessionDir, { recursive: true, force: true })
  }
}
