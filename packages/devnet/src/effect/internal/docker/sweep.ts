/**
 * Removing what earlier runs left behind: resources labelled by a session whose owner process on this host is gone,
 * or whose time to live has passed. Never the current session. Containers go first (with their anonymous volumes),
 * then networks, then volumes; a failure is reported and logged, never raised.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Os from "node:os"

import type * as Docker from "../../Docker.ts"
import { exists } from "../processRegistry.ts"
import { session } from "../session.ts"

type Labels = Docker.Labels | null | undefined

/**
 * Whether a session's resources are stale, from one resource's labels at time `now`.
 *
 * @internal
 */
export const isStale = (
  labels: Labels,
  now: number,
  options: { readonly olderThanMs?: number | undefined; readonly host: string; readonly current: string }
): boolean => {
  const id = labels?.["devnet.session"]
  if (id === undefined || id === options.current) return false
  const created = Date.parse(labels?.["devnet.created"] ?? "")
  const owner = Number(labels?.["devnet.owner-pid"])
  const checkable = labels?.["devnet.host"] === options.host && Number.isInteger(owner) && owner > 0
  // An explicit age removes anything older; otherwise a session whose owner this host can check lives as long as its
  // owner (a long `devnet up` keeps its containers), and the label's time to live only covers owners it cannot check.
  if (options.olderThanMs !== undefined && Number.isFinite(created) && created + options.olderThanMs < now) return true
  if (checkable) return !exists(owner)
  const ttl = Number(labels?.["devnet.ttl"] ?? "86400") * 1000
  return Number.isFinite(created) && created + ttl < now
}

/**
 * Sweeps stale sessions through `docker`.
 *
 * @internal
 */
export const sweep = Effect.fnUntraced(function*(docker: Docker.Docker["Service"], options: Docker.SweepOptions = {}) {
  const filter = options.session === undefined
    ? { "devnet.session": true as const }
    : { "devnet.session": options.session }
  const containers = yield* docker.listContainers(filter)
  const networks = yield* docker.listNetworks(filter)
  const volumes = yield* docker.listVolumes(filter)
  const now = Date.now()
  const settings = { olderThanMs: options.olderThanMs, host: Os.hostname(), current: session().id }
  const stale = (labels: Labels) =>
    options.session === undefined
      ? isStale(labels, now, settings)
      : labels?.["devnet.session"] !== settings.current
  const doomed = {
    containers: containers.filter((container) => stale(container.Labels)),
    networks: networks.filter((network) => stale(network.Labels)),
    volumes: volumes.filter((volume) => stale(volume.Labels))
  }
  const sessions = new Set(
    [
      ...doomed.containers.map((c) => c.Labels),
      ...doomed.networks.map((n) => n.Labels),
      ...doomed.volumes.map((v) => v.Labels)
    ]
      .map((labels) => labels?.["devnet.session"])
      .filter((id): id is string => id !== undefined)
  )
  const composeProjects = new Set(
    doomed.containers.map((container) => container.Labels["com.docker.compose.project"]).filter((
      name
    ): name is string => name !== undefined)
  )
  const failures: Array<{ readonly resource: string; readonly detail: string }> = []
  if (options.dryRun !== true) {
    const attempt = (resource: string, remove: Effect.Effect<void, { readonly message: string }>) =>
      remove.pipe(
        Effect.catch((error) =>
          Effect.andThen(
            Effect.sync(() => failures.push({ resource, detail: error.message })),
            Effect.logWarning(`devnet: sweeping ${resource} failed`, error.message)
          )
        )
      )
    yield* Effect.forEach(
      doomed.containers,
      (container) =>
        attempt(`container ${container.Id}`, docker.removeContainer(container.Id, { force: true, volumes: true })),
      {
        concurrency: 8
      }
    )
    yield* Effect.forEach(
      doomed.networks,
      (network) => attempt(`network ${network.Name}`, docker.removeNetwork(network.Id))
    )
    yield* Effect.forEach(
      doomed.volumes,
      (volume) => attempt(`volume ${volume.Name}`, docker.removeVolume(volume.Name))
    )
  }
  return {
    sessions: [...sessions],
    containers: doomed.containers.map((container) => container.Id),
    networks: doomed.networks.map((network) => network.Name),
    volumes: doomed.volumes.map((volume) => volume.Name),
    composeProjects: [...composeProjects],
    failures
  } satisfies Docker.SweepReport
})
