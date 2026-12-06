/**
 * @since 0.0.1
 */
import * as Clock from "effect/Clock"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import type * as HttpClient from "effect/http/HttpClient"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"

import type { Raw } from "../Backend.ts"
import * as DevnetError from "../DevnetError.ts"
import * as Logs from "../Logs.ts"
import * as Ports from "../Ports.ts"
import * as Readiness from "../Readiness.ts"
import * as Redaction from "../Redaction.ts"
import * as ResourceBudget from "../ResourceBudget.ts"

/**
 * A process the supervisor started and watches.
 *
 * @internal
 */
export interface Supervised {
  readonly logs: Logs.Logs
  readonly pid: number | undefined
  readonly startedAt: number
  readonly exited: Effect.Effect<Readiness.Exited>
  readonly crashed: Effect.Effect<never, DevnetError.DevnetError>
  readonly isRunning: Effect.Effect<boolean>
  readonly memory: Effect.Effect<Option.Option<number>>
}

const outputTailLength = 50

/**
 * Renders a command line for messages, manifests and pid files: `Redacted` arguments become `<redacted>` and the
 * rest go through the redaction.
 *
 * @internal
 */
export const renderArgv = (
  command: string,
  args: ReadonlyArray<string | Redacted.Redacted<string>>,
  redaction: Redaction.Redaction
): ReadonlyArray<string> => [
  command,
  ...args.map((arg) => Redacted.isRedacted(arg) ? "<redacted>" : Redaction.text(redaction, arg))
]

/**
 * Waits for the first output line that names the address the process listens on. The logs replay their buffer, so
 * a line printed before the wait started counts.
 *
 * @internal
 */
export const discoverListening = (
  logs: Logs.Logs,
  process: string
): Effect.Effect<Ports.Listening, DevnetError.DevnetError> =>
  logs.lines.pipe(
    Stream.map((line) => Ports.parseListening(line.line)),
    Stream.filter(Option.isSome),
    Stream.runHead,
    Effect.flatMap(Option.match({
      onSome: (listening) => Effect.succeed(listening.value),
      onNone: () =>
        Effect.fail(
          new DevnetError.DevnetError({
            module: "Backend",
            method: "start",
            chain: logs.chain,
            reason: new DevnetError.ReadinessFailed({
              process,
              check: "listening address",
              description: "its output ended before it printed the address it listens on"
            })
          })
        )
    }))
  )

/**
 * Starts a process and supervises it until the current scope closes.
 *
 * The order of the steps is the design: finalizers run in reverse, so the "stopping" mark registered after the
 * launch runs before the launch's own kill, and a teardown is never reported as a crash. Readiness runs after the
 * launch, in the caller's scope and outside any resource acquisition, so a timeout or an interruption closes the
 * scope and kills the half-started process.
 *
 * @internal
 */
export const supervise: (options: {
  readonly name: string
  readonly chain: string | undefined
  readonly cost: number | undefined
  readonly redaction: Redaction.Redaction | undefined
  readonly launch: Effect.Effect<Raw, DevnetError.DevnetError, Scope.Scope>
  /** Runs after the launch; the effect it returns runs after the process is stopped, such as removing a pid file. */
  readonly onLaunched?: ((raw: Raw) => Effect.Effect<Effect.Effect<void>>) | undefined
  readonly endpoint: (logs: Logs.Logs, name: string) => Effect.Effect<string, DevnetError.DevnetError>
  readonly readiness: Readiness.Readiness
}) => Effect.Effect<Supervised, DevnetError.DevnetError, Scope.Scope | HttpClient.HttpClient> = Effect.fnUntraced(
  function*(options) {
    const budget = yield* ResourceBudget.ResourceBudget
    yield* budget.acquire(options.cost ?? 1)
    const starting = yield* Scope.make()
    yield* Effect.addFinalizer(() => Scope.close(starting, Exit.void))
    yield* Scope.provide(starting)(budget.startSlot)

    const logs = yield* Logs.make({ source: options.name, chain: options.chain, redaction: options.redaction })
    // Registered before the launch, so it runs after the launch's own finalizer has stopped the process.
    let afterStop: Effect.Effect<void> = Effect.void
    yield* Effect.addFinalizer(() => Effect.suspend(() => afterStop))
    const raw = yield* options.launch
    if (options.onLaunched !== undefined) afterStop = yield* options.onLaunched(raw)

    let stopping = false
    yield* Effect.addFinalizer(() => Effect.sync(() => (stopping = true)))

    const pump = (stream: "stdout" | "stderr", bytes: Stream.Stream<Uint8Array, unknown>) =>
      Logs.pump(logs, bytes, { stream }).pipe(
        Effect.catchCause((cause) =>
          Effect.andThen(
            Logs.append(logs, `devnet: reading ${stream} failed`, { stream: "system" }),
            Effect.logWarning(`devnet: reading the ${stream} of ${options.name} failed`, cause)
          )
        )
      )
    yield* Effect.forkScoped(pump("stdout", raw.stdout))
    yield* Effect.forkScoped(pump("stderr", raw.stderr))

    const exit = yield* Deferred.make<Readiness.Exited>()
    // Detached, not scoped: `exited` must also complete when teardown stops the process, after the scope has
    // interrupted its own fibers. The watcher ends with the process, which teardown always stops.
    yield* Effect.forkDetach(Effect.flatMap(raw.exit, (exited) => Deferred.succeed(exit, exited)))
    const exited = Deferred.await(exit)

    const crashed: Effect.Effect<never, DevnetError.DevnetError> = Effect.flatMap(
      exited,
      (status) =>
        stopping ? Effect.never : Effect.flatMap(Logs.tailText(logs, outputTailLength), (outputTail) =>
          Effect.fail(
            new DevnetError.DevnetError({
              module: "Backend",
              method: "crashed",
              chain: options.chain,
              reason: new DevnetError.ProcessCrashed({
                process: options.name,
                phase: "Running",
                pid: status.pid,
                exitCode: status.exitCode,
                signal: status.signal,
                outputTail
              })
            })
          ))
    )

    const target: Readiness.Target = {
      process: options.name,
      chain: options.chain,
      logs,
      endpoint: (name) => options.endpoint(logs, name),
      exited
    }
    yield* Readiness.run(options.readiness, target)
    yield* Scope.close(starting, Exit.void)

    // A crash nobody awaits still shows up in the logs of the program.
    yield* Effect.forkScoped(
      Effect.flatMap(
        exited,
        (status) =>
          stopping ? Effect.void : Effect.logWarning("devnet process exited unexpectedly").pipe(
            Effect.annotateLogs({
              source: options.name,
              chain: options.chain ?? "",
              pid: status.pid ?? -1,
              exitCode: status.exitCode ?? -1,
              signal: status.signal ?? ""
            })
          )
      )
    )

    return {
      logs,
      pid: raw.pid,
      startedAt: Clock.Clock.defaultValue().currentTimeMillisUnsafe(),
      exited,
      crashed,
      isRunning: raw.isRunning,
      memory: raw.memory
    }
  }
)
