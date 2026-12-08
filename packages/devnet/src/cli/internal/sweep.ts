/**
 * `devnet sweep`: removes what earlier devnet runs left behind when their process died without stopping them: node
 * processes and their pid files, and Docker containers, networks and volumes.
 *
 * @since 0.0.1
 */
import * as Console from "effect/Console"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"

import * as Docker from "../../effect/Docker.ts"
import { sweep as sweepProcesses } from "../../effect/internal/processRegistry.ts"
import { nodePlatform } from "../../promise/internal/platform.ts"
import { json } from "./report.ts"

/**
 * The options of `devnet sweep`.
 *
 * @internal
 */
export interface SweepOptions {
  readonly dryRun: boolean
  readonly olderThan: Duration.Duration | undefined
  readonly docker: boolean
  readonly json: boolean
}

const sweepDocker = (options: SweepOptions) =>
  Docker.sweep({
    dryRun: options.dryRun,
    ...(options.olderThan === undefined ? {} : { olderThanMs: Duration.toMillis(options.olderThan) })
  }).pipe(
    Effect.provide(Docker.layer()),
    Effect.map((report) => ({ available: true as const, report })),
    // No Docker means nothing of devnet's can be running in it.
    Effect.catch(() => Effect.succeed({ available: false as const, report: undefined }))
  )

/**
 * Runs `devnet sweep`.
 *
 * @internal
 */
export const sweep = Effect.fnUntraced(function*(options: SweepOptions) {
  const processes = yield* sweepProcesses({ dryRun: options.dryRun })
  const docker = options.docker ? yield* sweepDocker(options) : { available: false as const, report: undefined }
  if (options.json) return yield* Console.log(json({ dryRun: options.dryRun, processes, docker: docker.report }))
  const verb = options.dryRun ? "would stop" : "stopped"
  yield* Console.log(
    `processes: ${verb} ${processes.killed.length}, removed ${processes.removed.length} stale pid file(s)`
  )
  for (const killed of processes.killed) {
    yield* Console.log(`  ${killed.name} (pid ${killed.pid}, session ${killed.session})`)
  }
  if (!options.docker) return
  if (!docker.available || docker.report === undefined) return yield* Console.log("docker: not available, skipped")
  const report = docker.report
  const verbDocker = options.dryRun ? "would remove" : "removed"
  yield* Console.log(
    `docker: ${verbDocker} ${report.containers.length} container(s), ${report.networks.length} network(s), ` +
      `${report.volumes.length} volume(s), ${report.composeProjects.length} compose project(s)`
  )
  for (const failure of report.failures) yield* Console.log(`  failed: ${failure.resource}: ${failure.detail}`)
}, Effect.provide(nodePlatform))
