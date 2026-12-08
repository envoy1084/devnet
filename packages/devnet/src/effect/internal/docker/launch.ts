/**
 * Creating and starting one container in the current scope, shared by `Container.run`, the container backend and
 * the container sidecar: pull, create (released by stop then remove), copy files, start, read the published ports.
 *
 * @since 0.0.1
 */
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"

import type * as Backend from "../../Backend.ts"
import * as DevnetError from "../../DevnetError.ts"
import type * as Docker from "../../Docker.ts"
import { lines } from "./demux.ts"

/**
 * What to start: the image and how to run it, independent of who asks.
 *
 * @internal
 */
export interface LaunchInput {
  /** The log source and label; also the network alias inside a stack. */
  readonly name: string
  readonly chain?: string | undefined
  readonly image: string
  readonly entrypoint?: ReadonlyArray<string> | undefined
  readonly command?: ReadonlyArray<string | Redacted.Redacted<string>> | undefined
  readonly env?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
  /** Port name → container tcp port, and a fixed host port when one is asked for. */
  readonly ports: Readonly<Record<string, { readonly container: number; readonly host?: number | undefined }>>
  readonly healthcheck?: Docker.CreateContainer["Healthcheck"]
  readonly tmpfs?: Readonly<Record<string, string>> | undefined
  /** Container path → `"anonymous"`, or a named volume devnet creates and removes. */
  readonly volumes?: Readonly<Record<string, "anonymous" | "named">> | undefined
  /** Host directories mounted at the same path. */
  readonly binds?: ReadonlyArray<string> | undefined
  readonly files?: Readonly<Record<string, string | Uint8Array>> | undefined
  readonly hostAccess?: boolean | undefined
  readonly user?: string | undefined
  readonly workingDir?: string | undefined
  readonly pull?: "missing" | "always" | "never" | undefined
  readonly auth?: Docker.RegistryAuth | undefined
  readonly platform?: string | undefined
  readonly stopTimeout?: Duration.Input | undefined
  readonly labels?: Readonly<Record<string, string>> | undefined
  readonly network?: { readonly name: string; readonly aliases: ReadonlyArray<string> } | undefined
  /** A one-shot job may exit before its ports are read; it then has none. */
  readonly oneShot?: boolean | undefined
}

/**
 * A started container: its id and the host port of each named port, all on `127.0.0.1`.
 *
 * @internal
 */
export interface Launched {
  readonly id: string
  readonly ports: Readonly<Record<string, number>>
}

/**
 * A container's last output lines, read from the Engine rather than a followed stream: it holds every line the
 * container wrote before it stopped.
 *
 * @internal
 */
export const lastOutput = (docker: Docker.Docker["Service"], id: string): Effect.Effect<ReadonlyArray<string>> =>
  lines(docker.logs(id, { tail: 50 })).pipe(
    Stream.map((line) => line.line),
    Stream.runCollect,
    Effect.orElseSucceed((): ReadonlyArray<string> => [])
  )

const reveal = (value: string | Redacted.Redacted<string>) => Redacted.isRedacted(value) ? Redacted.value(value) : value

const suffix = () => Math.random().toString(36).slice(2, 8)

const failure = (input: LaunchInput, reason: DevnetError.Reason) =>
  new DevnetError.DevnetError({ module: "Container", method: "run", chain: input.chain, reason })

const createBody = (
  input: LaunchInput,
  labels: Docker.Labels,
  named: Readonly<Record<string, string>>
): Docker.CreateContainer => {
  const portKeys = Object.values(input.ports).map((port) => `${port.container}/tcp`)
  const volumes = Object.entries(input.volumes ?? {}).map(([target, kind]) => ({
    Type: "volume" as const,
    Source: kind === "named" ? named[target]! : "",
    Target: target
  }))
  const binds = (input.binds ?? []).map((directory) => ({
    Type: "bind" as const,
    Source: directory,
    Target: directory
  }))
  return {
    Image: input.image,
    Entrypoint: input.entrypoint,
    Cmd: input.command?.map(reveal),
    Env: Object.entries(input.env ?? {}).map(([key, value]) => `${key}=${reveal(value)}`),
    User: input.user,
    WorkingDir: input.workingDir,
    Labels: labels,
    ExposedPorts: Object.fromEntries(portKeys.map((key) => [key, {}])),
    Healthcheck: input.healthcheck,
    HostConfig: {
      PortBindings: Object.fromEntries(
        Object.values(input.ports).map((port) => [
          `${port.container}/tcp`,
          [{ HostIp: "127.0.0.1", HostPort: port.host === undefined ? "" : String(port.host) }]
        ])
      ),
      ExtraHosts: input.hostAccess === false ? undefined : ["host.docker.internal:host-gateway"],
      // An init process forwards SIGTERM, so a stop does not wait out the timeout for a PID 1 that ignores it.
      Init: true,
      Tmpfs: input.tmpfs,
      Mounts: [...volumes, ...binds]
    },
    NetworkingConfig: input.network === undefined
      ? undefined
      : { EndpointsConfig: { [input.network.name]: { Aliases: input.network.aliases } } }
  }
}

const hostPorts = (
  input: LaunchInput,
  id: string,
  inspected: Docker.ContainerInspect
): Effect.Effect<Readonly<Record<string, number>>, DevnetError.DevnetError> => {
  const published: Record<string, number> = {}
  for (const [name, port] of Object.entries(input.ports)) {
    const bindings = inspected.NetworkSettings.Ports?.[`${port.container}/tcp`] ?? []
    const binding = bindings.find((entry) => entry.HostIp === "127.0.0.1") ?? bindings[0]
    const host = binding === undefined ? Number.NaN : Number.parseInt(binding.HostPort, 10)
    if (!Number.isInteger(host)) {
      return Effect.fail(failure(
        input,
        new DevnetError.ContainerFailed({
          phase: "start",
          image: input.image,
          container: id,
          logs: [],
          detail: `port ${name} (${port.container}/tcp) was not published`
        })
      ))
    }
    published[name] = host
  }
  return Effect.succeed(published)
}

/**
 * Pulls, creates, fills and starts a container owned by the current scope; closing the scope stops it (SIGTERM, then
 * SIGKILL after `stopTimeout`) and removes it with its anonymous and named volumes. Teardown failures are logged,
 * never raised.
 *
 * @internal
 */
export const launch: (
  docker: Docker.Docker["Service"],
  input: LaunchInput
) => Effect.Effect<Launched, DevnetError.DevnetError, Scope.Scope> = Effect.fnUntraced(function*(docker, input) {
  yield* docker.pull(input.image, { policy: input.pull, auth: input.auth, platform: input.platform })
  const labels = { ...docker.labels(input.name, input.chain), ...input.labels }
  const teardown = (what: string) => <E>(effect: Effect.Effect<void, E>) =>
    effect.pipe(
      Effect.catchCause((cause) => Effect.logWarning(`devnet: could not remove ${what} of ${input.name}`, cause))
    )

  // Volumes first, so they are removed after the container that uses them.
  const named: Record<string, string> = {}
  for (const [target, kind] of Object.entries(input.volumes ?? {})) {
    if (kind !== "named") continue
    named[target] = yield* Effect.acquireRelease(
      docker.createVolume(`devnet-${input.name}-${suffix()}`, labels),
      (volume) => teardown(`volume ${volume}`)(docker.removeVolume(volume))
    )
  }

  const stopSeconds = Math.ceil(Duration.toSeconds(Duration.fromInputUnsafe(input.stopTimeout ?? "5 seconds")))
  const id = yield* Effect.acquireRelease(
    docker.createContainer(createBody(input, labels, named), { name: `devnet-${input.name}-${suffix()}` }),
    (id) =>
      teardown("the container")(
        Effect.andThen(
          docker.stopContainer(id, { timeoutSeconds: stopSeconds }),
          docker.removeContainer(id, { force: true, volumes: true })
        )
      )
  )
  if (input.files !== undefined && Object.keys(input.files).length > 0) yield* docker.copyFiles(id, input.files)
  yield* docker.startContainer(id)
  const inspected = yield* docker.inspectContainer(id)
  // A container that already exited has no published ports: report its exit, not a missing port.
  if (!inspected.State.Running && input.oneShot === true) return { id, ports: {} }
  if (!inspected.State.Running) {
    return yield* failure(
      input,
      new DevnetError.ContainerFailed({
        phase: "exited",
        image: input.image,
        container: id,
        exitCode: inspected.State.ExitCode,
        logs: yield* lastOutput(docker, id)
      })
    )
  }
  const ports = yield* hostPorts(input, id, inspected)
  return { id, ports }
})

const outputOf = (docker: Docker.Docker["Service"], id: string, stream: "stdout" | "stderr") =>
  docker.logs(id, { follow: true }).pipe(
    Stream.filter((frame) => frame.stream === stream),
    Stream.map((frame) => frame.bytes)
  )

/**
 * A started container as the supervisor sees a process: its output streams, its exit and probes. It has no pid.
 *
 * @internal
 */
export const toRaw = (
  docker: Docker.Docker["Service"],
  id: string,
  listening: Backend.Raw["listening"]
): Backend.Raw => ({
  pid: undefined,
  stdout: outputOf(docker, id, "stdout"),
  stderr: outputOf(docker, id, "stderr"),
  exit: docker.waitContainer(id).pipe(
    Effect.map((exitCode) => ({ pid: undefined, exitCode, signal: undefined })),
    Effect.orElseSucceed(() => ({ pid: undefined, exitCode: undefined, signal: undefined }))
  ),
  isRunning: docker.inspectContainer(id).pipe(
    Effect.map((inspected) => inspected.State.Running),
    Effect.orElseSucceed(() => false)
  ),
  memory: Effect.succeed(Option.none()),
  listening
})
