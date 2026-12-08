/**
 * Running a container declaration: launch, logs, the exit, and readiness raced with the exit and a timeout. Stacks
 * run their services through it with a network, an alias and extra environment.
 *
 * @since 0.0.1
 */
import * as Deferred from "effect/Deferred"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Schedule from "effect/Schedule"
import type * as Scope from "effect/Scope"

import type * as Container from "../../Container.ts"
import * as DevnetError from "../../DevnetError.ts"
import * as Docker from "../../Docker.ts"
import * as Logs from "../../Logs.ts"
import * as Checks from "../../Readiness.ts"
import { lastOutput, launch } from "./launch.ts"

/**
 * How a stack runs one of its services.
 *
 * @internal
 */
export interface RunOptions {
  readonly network?: { readonly name: string; readonly alias: string } | undefined
  /** Added to the declaration's environment. */
  readonly env?: Readonly<Record<string, string>> | undefined
  /** Replaces the declaration's readiness. */
  readonly readiness?: Container.Readiness<string> | undefined
}

type Strategy = Container.Readiness<string>

const nanos = (input: Duration.Input | undefined) =>
  input === undefined ? undefined : Duration.toMillis(Duration.fromInputUnsafe(input)) * 1_000_000

const failure = (
  self: Container.Container,
  fields: Omit<ConstructorParameters<typeof DevnetError.ContainerFailed>[0], "image">
) =>
  new DevnetError.DevnetError({
    module: "Container",
    method: "run",
    reason: new DevnetError.ContainerFailed({ ...fields, image: self.image })
  })

const completes = (self: Strategy | undefined): boolean =>
  self !== undefined && (self._tag === "Completed" || (self._tag === "All" && self.strategies.some(completes)))

interface CompileContext {
  readonly container: Container.Container
  readonly docker: Docker.Docker["Service"]
  readonly id: string
  readonly exit: Deferred.Deferred<number, DevnetError.DevnetError>
}

const exitedNonZero = (context: CompileContext) =>
  Effect.flatMap(Deferred.await(context.exit), (exitCode) =>
    exitCode === 0 ? Effect.void : Effect.flatMap(
      lastOutput(context.docker, context.id),
      (logs) => Effect.fail(failure(context.container, { phase: "exited", container: context.id, exitCode, logs }))
    ))

const healthStatus = (context: CompileContext) =>
  context.docker.inspectContainer(context.id).pipe(
    Effect.map((inspected) => inspected.State.Health?.Status ?? "none"),
    Effect.repeat({ until: (status) => status !== "starting", schedule: Schedule.spaced("100 millis") }),
    Effect.flatMap((status) =>
      status === "healthy" ?
        Effect.void :
        Effect.flatMap(lastOutput(context.docker, context.id), (logs) =>
          Effect.fail(failure(context.container, {
            phase: "unhealthy",
            container: context.id,
            logs,
            detail: status === "none" ? "it has no health check" : "its health check failed"
          })))
    )
  )

// No readiness: healthy when the container has a health check, else ready once started.
const compile = (self: Strategy | undefined, context: CompileContext): Checks.Readiness => {
  if (self === undefined) {
    return context.container.healthcheck === undefined
      ? Checks.custom("started", () => Effect.void)
      : Checks.custom("healthy", () => healthStatus(context))
  }
  switch (self._tag) {
    case "Check":
      return self.check!
    case "All": {
      const [first, ...rest] = self.strategies.map((inner) => compile(inner, context))
      return first === undefined ? Checks.custom("started", () => Effect.void) : Checks.all(first, ...rest)
    }
    case "Completed":
      return Checks.custom("completed", () => exitedNonZero(context))
    case "Healthy":
      return Checks.custom("healthy", () => healthStatus(context))
  }
}

/**
 * Runs a container in the current scope and waits until it is ready.
 *
 * @internal
 */
export const runContainer: <Ports extends string>(
  self: Container.Container<Ports>,
  options?: RunOptions
) => Effect.Effect<Container.Handle<Ports>, DevnetError.DevnetError, Docker.Docker | Scope.Scope> = Effect
  .fnUntraced(function*<Ports extends string>(self: Container.Container<Ports>, options: RunOptions = {}) {
    const docker = yield* Docker.Docker
    const portNames = Object.keys(self.ports) as Array<Ports>
    const readiness = options.readiness ?? self.readiness
    const oneShot = completes(readiness)
    const alias = options.network?.alias ?? self.name
    const launched = yield* launch(docker, {
      ...self,
      env: { ...self.env, ...options.env },
      oneShot,
      ports: Object.fromEntries(portNames.map((name) => [name, { container: self.ports[name] }])),
      network: options.network === undefined ? undefined : { name: options.network.name, aliases: [alias] },
      healthcheck: self.healthcheck === undefined ? undefined : {
        Test: self.healthcheck.test,
        Interval: nanos(self.healthcheck.interval),
        Timeout: nanos(self.healthcheck.timeout),
        Retries: self.healthcheck.retries,
        StartPeriod: nanos(self.healthcheck.startPeriod)
      }
    })

    const logs = yield* Logs.make({ source: self.name })
    yield* Effect.forkScoped(
      Docker.intoLogs(logs, docker.logs(launched.id, { follow: true })).pipe(
        Effect.catchCause((cause) => Effect.logWarning(`devnet: reading the output of ${self.name} failed`, cause))
      )
    )
    const exit = yield* Deferred.make<number, DevnetError.DevnetError>()
    // Detached, not scoped: the wait ends when teardown stops the container, after the scope interrupted its fibers.
    yield* Effect.forkDetach(
      Effect.flatMap(Effect.exit(docker.waitContainer(launched.id)), (done) => Deferred.done(exit, done))
    )

    const urls = Object.fromEntries(portNames.map((name) => [name, `http://127.0.0.1:${launched.ports[name]}`]))
    const target: Checks.Target = {
      process: self.name,
      chain: undefined,
      logs,
      endpoint: (name) =>
        urls[name] === undefined
          ? Effect.fail(failure(self, {
            phase: "readiness",
            container: launched.id,
            logs: [],
            detail: `the readiness check reads port "${name}", which the container does not declare`
          }))
          : Effect.succeed(urls[name]),
      // A one-shot job is expected to exit: its own check reads the exit code.
      exited: oneShot ? Effect.never : Effect.map(
        Effect.orElseSucceed(Deferred.await(exit), () => -1),
        (exitCode) => ({ pid: undefined, exitCode, signal: undefined })
      )
    }
    yield* Checks.run(compile(readiness, { container: self, docker, id: launched.id, exit }), target, {
      timeout: self.startupTimeout ?? "60 seconds"
    }).pipe(
      Effect.provide(FetchHttpClient.layer),
      Effect.catchReason(
        "DevnetError",
        "ProcessCrashed",
        (reason) =>
          Effect.flatMap(
            lastOutput(docker, launched.id),
            (logs) =>
              Effect.fail(failure(self, { phase: "exited", container: launched.id, exitCode: reason.exitCode, logs }))
          )
      )
    )

    return {
      id: launched.id,
      name: self.name,
      ports: Object.fromEntries(portNames.map((name) => [name, {
        host: "127.0.0.1",
        port: launched.ports[name]!,
        url: urls[name]!
      }])),
      internal: Object.fromEntries(portNames.map((name) => [name, `http://${alias}:${self.ports[name]}`])),
      logs,
      exited: Deferred.await(exit)
    } as Container.Handle<Ports>
  })
