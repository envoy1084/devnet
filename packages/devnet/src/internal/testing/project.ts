/**
 * Running a test session for one Vitest project: slots sized to the run, the descriptor provided to workers, and
 * watch reruns; or a devnet another process runs, attached from its manifest.
 *
 * @since 0.0.1
 */
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as ManagedRuntime from "effect/ManagedRuntime"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Crypto from "node:crypto"
import * as Fs from "node:fs"
import * as Path from "node:path"
import type { TestProject } from "vitest/node"

import * as Devnet from "../../effect/Devnet.ts"
import { nodePlatform } from "../../promise/internal/platform.ts"
import type { DevnetPluginOptions } from "../../vitest/plugin.ts"
import { budgetOf } from "./budget.ts"
import { startSession, startupError } from "./session.ts"

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

const decodeManifest = Schema.decodeUnknownSync(Schema.fromJsonString(Devnet.Manifest))

const readManifest = (file: string): Devnet.Manifest => {
  if (!Fs.existsSync(file)) {
    throw new Error(`devnet: no running devnet: ${file} does not exist; start one with \`devnet up\` first`)
  }
  try {
    return decodeManifest(Fs.readFileSync(file, "utf8"))
  } catch (error) {
    throw new Error(`devnet: ${file} is not a devnet manifest: ${message(error)}`, { cause: error })
  }
}

/**
 * Points `project` at a devnet another process runs, from its manifest: one worker, which attaches to it. Throws an
 * `Error` Vitest prints when the manifest is missing, unreadable, or from another declaration.
 */
const attachProject = (project: TestProject, devnet: Devnet.Devnet.Any, attach: string, logsDir?: string) => {
  const file = Path.resolve(project.config.root, attach)
  const manifest = readManifest(file)
  if (manifest.fingerprint !== Devnet.fingerprint(devnet)) {
    throw new Error(
      `devnet: the devnet in ${file} ("${manifest.devnet}") was started from a different declaration than ` +
        `"${devnet.identifier}"; restart \`devnet up\` with the same declaration`
    )
  }
  // One devnet: tests on it run one at a time.
  project.config.maxWorkers = 1
  project.provide("devnet:attached", {
    session: Crypto.randomUUID(),
    manifest,
    reportsDir: Path.join(logsDir ?? Path.join(project.config.root, ".devnet", "vitest"), "reports")
  })
}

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
  // Tests on one devnet run one at a time, so a shared `sequence.concurrent` would fail all but the first of a file.
  project.config.sequence.concurrent = false
  project.provide("devnet:tests", {
    isolation: options.isolation ?? "snapshot",
    attachments: options.attachments ?? "on-failure"
  })
  if (options.attach !== undefined) {
    attachProject(project, devnet, options.attach, options.logsDir)
    return async () => {}
  }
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
  const id = Crypto.randomUUID()
  const session = await runtime.runPromise(
    startSession(devnet, { session: id, slots, logsDir }).pipe(
      Effect.timeoutOrElse({
        duration: Duration.millis(options.startupTimeout ?? 60_000),
        orElse: () =>
          Effect.die(new Error(`the devnet slots did not start within ${options.startupTimeout ?? 60_000} ms`))
      }),
      Scope.provide(scope)
    ) as Effect.Effect<Effect.Success<ReturnType<typeof startSession>>, unknown>
  ).catch(async (error: unknown) => {
    await close()
    throw startupError(error, { slots, logsDir, session: id })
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
  // Slot logs serve failure reports while tests run, and a run that did not pass keeps them for what the reports' tails
  // cut off. Reports themselves are kept elsewhere in `logsDir`.
  return async () => {
    await close()
    const { state } = project.vitest
    const passed = state.getUnhandledErrors().length === 0 &&
      state.getTestModules().every((module) =>
        module.project !== project || module.state() === "passed" || module.state() === "skipped"
      )
    if (passed) return Fs.rmSync(sessionLogs, { recursive: true, force: true })
    process.stderr.write(`devnet: the run did not pass; its slot logs are in ${sessionLogs}\n`)
  }
}
