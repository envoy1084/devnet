/**
 * Running a test session for one Vitest project: slots sized to the run, the descriptor provided to workers, and
 * watch reruns.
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
import type { TestProject } from "vitest/node"

import * as Devnet from "../../effect/Devnet.ts"
import { nodePlatform } from "../../promise/internal/platform.ts"
import type { DevnetPluginOptions } from "../../vitest/plugin.ts"
import { budgetOf } from "./budget.ts"
import { startSession } from "./session.ts"

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Starts the slots for `project`, provides the descriptor, wires watch reruns, and returns the teardown. A startup
 * failure stops every slot already started and rejects with an `Error` Vitest prints. `reload` re-imports the
 * declaration on a rerun, so a changed declaration rebuilds the slots.
 *
 * @internal
 */
export const runSession = async (
  project: TestProject,
  devnet: Devnet.Devnet.Any,
  options: Omit<DevnetPluginOptions, "config" | "export">,
  reload?: (() => Promise<Devnet.Devnet.Any>) | undefined
): Promise<() => Promise<void>> => {
  const wanted = typeof options.slots === "number" ? options.slots : budgetOf(devnet, options.budget)
  const slots = Math.max(1, Math.min(wanted, project.config.maxWorkers))
  // Every worker needs a slot: a run with more workers than slots would leave some without a devnet.
  project.config.maxWorkers = slots
  const runtime = ManagedRuntime.make(nodePlatform)
  const scope = await runtime.runPromise(Scope.make())
  const close = async () => {
    await runtime.runPromise(Scope.close(scope, Exit.void))
    await runtime.dispose()
  }
  const logsDir = options.logsDir ?? Path.join(project.config.root, ".devnet", "vitest")
  const session = await runtime.runPromise(
    startSession(devnet, { slots, logsDir }).pipe(
      Effect.timeoutOrElse({
        duration: Duration.millis(options.startupTimeout ?? 60_000),
        orElse: () =>
          Effect.die(new Error(`the devnet slots did not start within ${options.startupTimeout ?? 60_000} ms`))
      }),
      Scope.provide(scope)
    ) as Effect.Effect<Effect.Success<ReturnType<typeof startSession>>, unknown>
  ).catch(async (error: unknown) => {
    await close()
    throw new Error(`devnet: the global setup could not start ${slots} slot(s): ${message(error)}`)
  })
  project.provide("devnet:descriptor", session.descriptor())
  const sessionLogs = Path.join(logsDir, session.descriptor().session)
  project.onTestsRerun(async () => {
    const next = reload === undefined ? devnet : await reload()
    if (options.reuse !== false && Devnet.fingerprint(next) === session.descriptor().fingerprint) {
      await runtime.runPromise(session.baseline)
      return
    }
    await runtime.runPromise(session.rebuild(next).pipe(Scope.provide(scope)) as Effect.Effect<void, unknown>)
    project.provide("devnet:descriptor", session.descriptor())
  })
  // Slot logs serve failure reports while tests run; reports themselves are kept elsewhere in `logsDir`.
  return async () => {
    await close()
    Fs.rmSync(sessionLogs, { recursive: true, force: true })
  }
}
