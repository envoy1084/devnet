/**
 * The container `Backend` and `Sidecar` services: chain specs and sidecar specs that ask for a container start
 * through `launch`, under the same supervision as local processes (logs, readiness raced with the exit, crash
 * reports).
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import type * as Redacted from "effect/Redacted"

import * as Backend from "../../Backend.ts"
import * as DevnetError from "../../DevnetError.ts"
import * as Docker from "../../Docker.ts"
import * as Ports from "../../Ports.ts"
import * as Redaction from "../../Redaction.ts"
import * as Sidecar from "../../Sidecar.ts"
import { supervise } from "../supervisor.ts"
import { type Engine, engines } from "./engines.ts"
import { launch, type Launched, type LaunchInput, toRaw } from "./launch.ts"

const anvilPort = 8545

// anvil listens on every interface of its own network namespace; the published port stays on the host's loopback.
const containerArgs = (args: ReadonlyArray<string | Redacted.Redacted<string>>) => {
  const rewritten = [...args]
  const set = (flag: string, value: string) => {
    const index = rewritten.indexOf(flag)
    if (index === -1) rewritten.push(flag, value)
    else rewritten[index + 1] = value
  }
  set("--host", "0.0.0.0")
  set("--port", String(anvilPort))
  return rewritten
}

const anvilInput = (spec: Backend.Spec, ref: Backend.Ref): LaunchInput => {
  const uid = globalThis.process.getuid?.()
  const gid = globalThis.process.getgid?.()
  return {
    name: spec.name,
    chain: spec.chain,
    image: ref.image!,
    entrypoint: ["anvil"],
    command: containerArgs(spec.args),
    // Without a writable home, anvil cannot keep its fork cache.
    env: { HOME: "/tmp", ...spec.env },
    ports: { rpc: { container: anvilPort, host: spec.port._tag === "Fixed" ? spec.port.port : undefined } },
    // Same path inside, so the arguments that name files in it need no rewriting.
    binds: spec.cwd === undefined ? undefined : [spec.cwd],
    workingDir: spec.cwd,
    // Files anvil writes in the mounted directory belong to the user running devnet.
    user: uid === undefined || gid === undefined ? undefined : `${uid}:${gid}`,
    labels: spec.labels
  }
}

const engineInput = (spec: Backend.Spec, ref: Backend.Ref, engine: Engine): LaunchInput => ({
  name: spec.name,
  chain: spec.chain,
  image: ref.image!,
  entrypoint: engine.entrypoint,
  command: spec.args,
  env: spec.env,
  ports: { rpc: { container: engine.port, host: spec.port._tag === "Fixed" ? spec.port.port : undefined } },
  tmpfs: engine.tmpfs,
  labels: spec.labels
})

const unsupported = (spec: Backend.Spec, capability: string) =>
  new DevnetError.DevnetError({
    module: "Backend",
    method: "start",
    chain: spec.chain,
    reason: new DevnetError.Unsupported({ capability, backend: "container" })
  })

/**
 * A backend that starts container specs in Docker and the others on the backend it wraps.
 *
 * @internal
 */
export const makeBackend = Effect.gen(function*() {
  const underlying = yield* Backend.Backend
  const docker = yield* Docker.Docker
  const containers = yield* Backend.make({
    kind: "container",
    supports: (engine) => engine === "anvil" || Object.hasOwn(engines, engine),
    launch: (spec) => {
      const ref = spec.backend
      if (ref === undefined || ref.image === undefined) {
        return Effect.fail(unsupported(spec, "a container spec without an image"))
      }
      const input = spec.engine === "anvil"
        ? anvilInput(spec, ref)
        : engineInput(spec, ref, engines[spec.engine as Engine["name"]])
      return Effect.map(
        launch(docker, input),
        (launched) => toRaw(docker, launched.id, { host: "127.0.0.1", port: Ports.Port(launched.ports["rpc"]!) })
      )
    }
  })
  return Backend.Backend.of({
    kind: underlying.kind,
    supports: (engine) => underlying.supports(engine) || containers.supports(engine),
    start: (spec) => spec.backend?.kind === "container" ? containers.start(spec) : underlying.start(spec)
  })
})

const sidecarFailure = (spec: Sidecar.Spec, description: string) =>
  new DevnetError.DevnetError({
    module: "Sidecar",
    method: "run",
    chain: spec.chain,
    reason: new DevnetError.InvalidConfig({ path: `${spec.name}.ports`, description })
  })

/**
 * A sidecar service that runs the specs `select` picks as containers and the others on the service it wraps.
 *
 * @internal
 */
export const makeSidecar = Effect.fnUntraced(function*(select: (spec: Sidecar.Spec) => boolean) {
  const underlying = yield* Sidecar.Sidecar
  const docker = yield* Docker.Docker
  const httpClient = yield* HttpClient.HttpClient

  const runContainer = Effect.fnUntraced(function*(spec: Sidecar.Spec) {
    const containerPorts: Record<string, Ports.Port> = {}
    for (const [name, mode] of Object.entries(spec.ports)) {
      if (typeof mode !== "number") {
        return yield* sidecarFailure(spec, `a container sidecar declares container port numbers; ${name} is ${mode}`)
      }
      containerPorts[name] = Ports.Port(mode)
    }
    const image = spec.image === undefined ? undefined : `${spec.image.name}:${spec.image.tag}`
    if (image === undefined) return yield* sidecarFailure(spec, "a container sidecar needs an image")
    const binary = spec.command.binary

    let launched: Launched | undefined
    const hostPorts = () =>
      Object.fromEntries(Object.keys(containerPorts).map((name) => [name, Ports.Port(launched!.ports[name]!)]))
    const supervised = yield* supervise({
      name: spec.name,
      chain: spec.chain,
      cost: spec.cost,
      redaction: spec.redaction ?? Redaction.empty,
      launch: Effect.map(
        launch(docker, {
          name: spec.name,
          chain: spec.chain,
          image,
          entrypoint: typeof binary === "string" && binary !== "" ? [binary] : undefined,
          command: spec.command.args(containerPorts),
          env: spec.command.env,
          ports: Object.fromEntries(Object.entries(containerPorts).map(([name, port]) => [name, { container: port }])),
          labels: spec.labels
        }),
        (done) => {
          launched = done
          return toRaw(docker, done.id, undefined)
        }
      ),
      endpoint: (_, name) => {
        const url = spec.endpoints(hostPorts(), "127.0.0.1")[name]
        return url === undefined
          ? Effect.fail(
            sidecarFailure(spec, `the readiness check uses endpoint "${name}", which endpoints does not define`)
          )
          : Effect.succeed(url)
      },
      readiness: spec.readiness
    }).pipe(Effect.provideService(HttpClient.HttpClient, httpClient))

    const ports = hostPorts()
    return Sidecar.makeHandle({
      kind: "container",
      name: spec.name,
      pid: undefined,
      ports,
      endpoints: spec.endpoints(ports, "127.0.0.1"),
      logs: supervised.logs,
      exited: supervised.exited,
      crashed: supervised.crashed,
      memory: supervised.memory
    })
  })

  return Sidecar.Sidecar.of({
    kind: underlying.kind,
    run: (spec) => select(spec) ? runContainer(spec) : underlying.run(spec)
  })
})
