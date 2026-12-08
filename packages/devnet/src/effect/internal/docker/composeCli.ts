/**
 * The `docker compose` CLI: the resolved config of a project, the override file that labels everything it creates,
 * and running the CLI against the socket the `Docker` service found.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Redacted from "effect/Redacted"
import * as Stream from "effect/Stream"

import * as DevnetError from "../../DevnetError.ts"

/**
 * What devnet reads of `docker compose config --format json`.
 *
 * @internal
 */
export interface ComposeConfig {
  readonly services: Readonly<Record<string, { readonly networkMode: string | undefined }>>
  /** Networks and volumes the project creates (not `external` ones). */
  readonly networks: ReadonlyArray<string>
  readonly volumes: ReadonlyArray<string>
}

type Raw = Readonly<Record<string, unknown>>

const record = (value: unknown): Raw =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Raw : {}

const owned = (entries: Raw) =>
  Object.entries(entries).filter(([, value]) => record(value)["external"] !== true).map(([name]) => name)

/**
 * Decodes the output of `docker compose config --format json`.
 *
 * @internal
 */
export const parseConfig = (json: string): ComposeConfig => {
  const parsed = record(JSON.parse(json))
  return {
    services: Object.fromEntries(
      Object.entries(record(parsed["services"])).map(([name, service]) => {
        const mode = record(service)["network_mode"]
        return [name, { networkMode: typeof mode === "string" ? mode : undefined }]
      })
    ),
    networks: owned(record(parsed["networks"])),
    volumes: owned(record(parsed["volumes"]))
  }
}

/**
 * The services on the host's network.
 *
 * @internal
 */
export const hostNetworkServices = (config: ComposeConfig): ReadonlyArray<string> =>
  Object.entries(config.services).filter(([, service]) => service.networkMode === "host").map(([name]) => name)

/**
 * An override file (JSON is YAML) adding devnet's labels to every service, network and volume of the project, so
 * the sweep finds whatever a killed run left behind.
 *
 * @internal
 */
export const overrideFor = (
  config: ComposeConfig,
  labels: (source: string) => Readonly<Record<string, string>>,
  identifier: string
): string =>
  JSON.stringify({
    services: Object.fromEntries(
      Object.keys(config.services).map((name) => [name, { labels: labels(`${identifier}/${name}`) }])
    ),
    ...(config.networks.length === 0
      ? {}
      : { networks: Object.fromEntries(config.networks.map((name) => [name, { labels: labels(identifier) }])) }),
    ...(config.volumes.length === 0
      ? {}
      : { volumes: Object.fromEntries(config.volumes.map((name) => [name, { labels: labels(identifier) }])) })
  })

/**
 * The host port in `docker compose port` output, such as `127.0.0.1:49153` or `[::]:49153`.
 *
 * @internal
 */
export const parsePort = (output: string): { readonly host: string; readonly port: number } | undefined => {
  const match = /^(.*):(\d+)$/.exec(output.trim().split("\n")[0]?.trim() ?? "")
  if (match === null) return undefined
  return { host: match[1]!.replace(/^\[|\]$/g, ""), port: Number(match[2]) }
}

/**
 * What a CLI invocation printed and how it ended.
 *
 * @internal
 */
export interface CliResult {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

/**
 * Runs `docker compose <args>` against `socket`, with `env` on top of the environment.
 *
 * @internal
 */
export const compose = Effect.fnUntraced(function*(input: {
  readonly socket: string
  readonly args: ReadonlyArray<string>
  readonly cwd: string
  readonly env?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
}) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const env = Object.fromEntries(
    Object.entries(input.env ?? {}).map((
      [key, value]
    ) => [key, Redacted.isRedacted(value) ? Redacted.value(value) : value])
  )
  return yield* Effect.scoped(Effect.gen(function*() {
    const child = yield* spawner.spawn(
      ChildProcess.make("docker", ["compose", ...input.args], {
        cwd: input.cwd,
        extendEnv: true,
        // The CLI talks to the daemon the API client found.
        env: { ...env, DOCKER_HOST: `unix://${input.socket}` },
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
        forceKillAfter: "5 seconds"
      })
    )
    const [stdout, stderr, exitCode] = yield* Effect.all([
      Stream.mkString(Stream.decodeText(child.stdout)),
      Stream.mkString(Stream.decodeText(child.stderr)),
      child.exitCode
    ], { concurrency: "unbounded" })
    return { exitCode: Number(exitCode), stdout, stderr } satisfies CliResult
  })).pipe(
    Effect.mapError((cause) =>
      new DevnetError.DevnetError({
        module: "Compose",
        method: "run",
        reason: new DevnetError.DockerUnavailable({
          detail: "compose-missing",
          tried: ["docker compose"],
          hint: "install the docker CLI with the compose plugin",
          cause
        })
      })
    )
  )
})
