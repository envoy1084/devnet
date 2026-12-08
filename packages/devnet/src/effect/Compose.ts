/**
 * Docker Compose projects, run through the `docker compose` CLI for the length of a scope.
 *
 * A `Compose` declaration names compose files and the ports to read back. `run` starts the project under a name of
 * its own, with devnet's labels added to everything it creates, waits until its services are running and healthy,
 * reads the published ports, streams the containers' output, and takes the project down when the scope closes.
 *
 * @stability experimental
 * @since 0.0.1
 */
import type { NonEmptyReadonlyArray } from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import { dual } from "effect/Function"
import * as Path from "effect/Path"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import type * as Redacted from "effect/Redacted"
import type * as Scope from "effect/Scope"

import * as DevnetError from "./DevnetError.ts"
import * as Docker from "./Docker.ts"
import { compose, hostNetworkServices, overrideFor, parseConfig, parsePort } from "./internal/docker/composeCli.ts"
import * as Logs from "./Logs.ts"

const TypeId = "~devnet/effect/Compose"

/**
 * What `make` takes.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Options<Ports extends string> {
  /** The compose files, in order. */
  readonly files: NonEmptyReadonlyArray<string>
  /** The project directory; the first file's directory by default. */
  readonly projectDirectory?: string | undefined
  readonly profiles?: ReadonlyArray<string> | undefined
  /** The services to start; all by default. */
  readonly services?: ReadonlyArray<string> | undefined
  /** Added to the CLI's environment, for variable substitution in the files. */
  readonly env?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
  readonly envFile?: string | undefined
  /** Port name → the service and its container port, read back after the start. */
  readonly ports?: Readonly<Record<Ports, readonly [service: string, containerPort: number]>> | undefined
  /** How long `up --wait` may take; 120 seconds by default. */
  readonly waitTimeout?: Duration.Input | undefined
  readonly pull?: "missing" | "always" | "never" | undefined
  /** Allows services with `network_mode: host`, refused by default: they bypass the isolation of a project. */
  readonly allowHostNetwork?: boolean | undefined
}

/**
 * A compose declaration: data, started by `run`.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Compose<Id extends string, Ports extends string>
  extends Pipeable.Pipeable, Omit<Options<Ports>, "ports">
{
  readonly [TypeId]: typeof TypeId
  readonly identifier: Id
  readonly ports: Readonly<Record<Ports, readonly [service: string, containerPort: number]>>
}

/**
 * Any compose declaration.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export type Any = Compose<string, string>

/**
 * A running compose project, valid until the scope that ran it closes.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Handle<Ports extends string> {
  /** The project name, unique to this run. */
  readonly project: string
  readonly ports: Readonly<Record<Ports, { readonly host: string; readonly port: number; readonly url: string }>>
  /** The output of the project's containers. */
  readonly logs: Logs.Logs
}

/**
 * Checks whether a value is a `Compose` declaration.
 *
 * @stability experimental
 * @category guards
 * @since 0.0.1
 */
export const isCompose = (u: unknown): u is Any => Predicate.hasProperty(u, TypeId)

const Proto = { ...Pipeable.Prototype, [TypeId]: TypeId }

/**
 * Declares a compose project. Nothing runs until `run`.
 *
 * **Example** (A project with a web port)
 *
 * ```ts
 * import { Compose } from "devnet/effect"
 *
 * const app = Compose.make("app", { files: ["./compose.yaml"], ports: { web: ["web", 8080] } })
 * ```
 *
 * @stability experimental
 * @category constructors
 * @since 0.0.1
 */
export const make = <const Id extends string, const Ports extends string = never>(
  identifier: Id,
  options: Options<Ports>
): Compose<Id, Ports> => Object.assign(Object.create(Proto), { ...options, identifier, ports: options.ports ?? {} })

const failure = (phase: DevnetError.ContainerFailed["phase"], detail: string, logs: ReadonlyArray<string> = []) =>
  new DevnetError.DevnetError({
    module: "Compose",
    method: "run",
    reason: new DevnetError.ContainerFailed({ phase, logs, detail })
  })

const tail = (text: string) => text.split("\n").filter((line) => line.trim() !== "").slice(-50)

const runImpl = Effect.fnUntraced(function*<Id extends string, Ports extends string>(self: Compose<Id, Ports>) {
  const docker = yield* Docker.Docker
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const files = self.files.map((file) => path.resolve(file))
  const cwd = self.projectDirectory === undefined ? path.dirname(files[0]!) : path.resolve(self.projectDirectory)
  const cli = (args: ReadonlyArray<string>) => compose({ socket: docker.socket, args, cwd, env: self.env })

  const version = yield* cli(["version", "--format", "json"])
  if (version.exitCode !== 0) {
    return yield* new DevnetError.DevnetError({
      module: "Compose",
      method: "run",
      reason: new DevnetError.DockerUnavailable({
        detail: "compose-missing",
        tried: ["docker compose version"],
        hint: "install the compose plugin of the docker CLI"
      })
    })
  }

  const labels = docker.labels(self.identifier)
  const session = labels["devnet.session"]!.slice(0, 8)
  const project = `devnet-${session}-${self.identifier}-${Math.random().toString(36).slice(2, 6)}`
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "-")
  const base = [
    "-p",
    project,
    ...files.flatMap((file) => ["-f", file]),
    ...(self.profiles ?? []).flatMap((profile) => ["--profile", profile]),
    ...(self.envFile === undefined ? [] : ["--env-file", path.resolve(self.envFile)])
  ]

  const configured = yield* cli([...base, "config", "--format", "json"])
  if (configured.exitCode !== 0) {
    return yield* failure("compose-config", "docker compose config failed", tail(configured.stderr))
  }
  const config = parseConfig(configured.stdout)
  const onHost = hostNetworkServices(config)
  if (onHost.length > 0 && self.allowHostNetwork !== true) {
    return yield* new DevnetError.DevnetError({
      module: "Compose",
      method: "run",
      reason: new DevnetError.Unsupported({
        capability: `network_mode: host (services ${onHost.join(", ")}); pass allowHostNetwork: true to allow it`,
        engine: `compose project ${self.identifier}`
      })
    })
  }

  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "devnet-compose-" }).pipe(
    Effect.mapError((cause) => failure("compose-config", "could not write the override file", [String(cause)]))
  )
  const override = path.join(directory, "devnet.override.yaml")
  yield* fs.writeFileString(override, overrideFor(config, (source) => docker.labels(source), self.identifier)).pipe(
    Effect.mapError((cause) => failure("compose-config", "could not write the override file", [String(cause)]))
  )
  const withOverride = [...base, "-f", override]

  // Registered before `up`, so a project that started half way is taken down too. Never masks the result.
  yield* Effect.addFinalizer(() =>
    cli([...withOverride, "down", "-v", "--remove-orphans", "-t", "5"]).pipe(
      Effect.flatMap((result) =>
        result.exitCode === 0
          ? Effect.void
          : Effect.logWarning(`devnet: compose down of ${project} failed`, result.stderr)
      ),
      Effect.catchCause((cause) => Effect.logWarning(`devnet: compose down of ${project} failed`, cause))
    )
  )
  const waitSeconds = Math.ceil(Duration.toSeconds(Duration.fromInputUnsafe(self.waitTimeout ?? "120 seconds")))
  const up = yield* cli([
    ...withOverride,
    "up",
    "-d",
    "--wait",
    "--wait-timeout",
    String(waitSeconds),
    ...(self.pull === undefined ? [] : ["--pull", self.pull]),
    ...(self.services ?? [])
  ])
  if (up.exitCode !== 0) {
    const output = yield* cli([...withOverride, "logs", "--no-color", "--tail", "50"])
    return yield* failure("compose-up", tail(up.stderr).join("\n"), tail(output.stdout))
  }

  const ports: Record<string, { readonly host: string; readonly port: number; readonly url: string }> = {}
  for (
    const [name, [service, containerPort]] of Object.entries(self.ports) as Array<[string, readonly [string, number]]>
  ) {
    const read = yield* cli([...withOverride, "port", service, String(containerPort)])
    const published = read.exitCode === 0 ? parsePort(read.stdout) : undefined
    if (published === undefined) {
      return yield* failure(
        "compose-up",
        `port ${name} (${service} ${containerPort}) is not published`,
        tail(read.stderr)
      )
    }
    const wildcard = published.host === "0.0.0.0" || published.host === "::"
    if (wildcard) {
      yield* Effect.logWarning(`devnet: ${service} publishes ${containerPort} on every interface; bind 127.0.0.1`)
    }
    const host = wildcard ? "127.0.0.1" : published.host
    ports[name] = { host, port: published.port, url: `http://${host}:${published.port}` }
  }

  const logs = yield* Logs.make({ source: self.identifier })
  const containers = yield* docker.listContainers({ "com.docker.compose.project": project })
  for (const container of containers) {
    yield* Effect.forkScoped(
      Docker.intoLogs(logs, docker.logs(container.Id, { follow: true })).pipe(
        Effect.catchCause((cause) => Effect.logWarning(`devnet: reading the output of ${project} failed`, cause))
      )
    )
  }
  return { project, ports, logs } as Handle<Ports>
})

/**
 * Starts a compose project in the current scope and waits until its services are up.
 *
 * **Details**
 *
 * - The project name is unique to the run; devnet's labels are added to every service, network and volume through
 *   an override file, so `Docker.sweep` removes what a killed run left behind.
 * - `network_mode: host` fails with `Unsupported` unless `allowHostNetwork` is set.
 * - `up --wait` waits for running and healthy services; a failure is `ContainerFailed` (phase `compose-up`) with the
 *   CLI's output and the services' last lines.
 * - Closing the scope runs `down -v --remove-orphans`; its failure is logged, never raised.
 *
 * **Gotchas**
 *
 * Needs the `docker` CLI with the compose plugin (`DockerUnavailable` with detail `compose-missing` otherwise).
 *
 * @stability experimental
 * @category running
 * @since 0.0.1
 */
export const run: {
  (): <Id extends string, Ports extends string>(
    self: Compose<Id, Ports>
  ) => Effect.Effect<
    Handle<Ports>,
    DevnetError.DevnetError,
    Docker.Docker | ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path | Scope.Scope
  >
  <Id extends string, Ports extends string>(self: Compose<Id, Ports>): Effect.Effect<
    Handle<Ports>,
    DevnetError.DevnetError,
    Docker.Docker | ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path | Scope.Scope
  >
} = dual((args) => isCompose(args[0]), (self: Any) => runImpl(self))
