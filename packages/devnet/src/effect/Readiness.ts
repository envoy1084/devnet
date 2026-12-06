/**
 * Checks that decide when a started process is ready.
 *
 * A readiness check is data: a log line to wait for, a JSON-RPC method or HTTP path that must answer, a custom
 * check, or `all` / `any` of those. `run` waits for it while racing the process's exit, so a crash fails at once
 * with the process's last output instead of waiting out the timeout, and bounds the wait with a wall-clock
 * timeout that ignores `TestClock`.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { NonEmptyReadonlyArray } from "effect/Array"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Option from "effect/Option"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"

import * as DevnetError from "./DevnetError.ts"
import * as jsonRpc from "./internal/jsonRpc.ts"
import * as Logs from "./Logs.ts"

const TypeId = "~devnet/effect/Readiness"

/**
 * Waits for a line matching `pattern` on one of the process's output streams.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface LogLine extends Pipeable.Pipeable {
  readonly [TypeId]: typeof TypeId
  readonly _tag: "LogLine"
  readonly pattern: RegExp
  readonly stream: "stdout" | "stderr" | "any"
}

/**
 * Polls a JSON-RPC method until it returns a result that `expect` accepts.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Rpc extends Pipeable.Pipeable {
  readonly [TypeId]: typeof TypeId
  readonly _tag: "Rpc"
  /** The name of the target's endpoint to call. */
  readonly endpoint: string
  readonly method: string
  readonly params: ReadonlyArray<unknown>
  readonly expect: ((result: unknown) => boolean) | undefined
}

/**
 * Polls an HTTP path until it answers with `status`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Http extends Pipeable.Pipeable {
  readonly [TypeId]: typeof TypeId
  readonly _tag: "Http"
  readonly endpoint: string
  readonly path: string
  readonly status: number
}

/**
 * Ready when every check is ready; the checks run concurrently.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface All extends Pipeable.Pipeable {
  readonly [TypeId]: typeof TypeId
  readonly _tag: "All"
  readonly checks: NonEmptyReadonlyArray<Readiness>
}

/**
 * Ready as soon as one check is ready.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Any extends Pipeable.Pipeable {
  readonly [TypeId]: typeof TypeId
  readonly _tag: "Any"
  readonly checks: NonEmptyReadonlyArray<Readiness>
}

/**
 * A check written as an effect. Its failure is final: the process is reported as never becoming ready.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Custom extends Pipeable.Pipeable {
  readonly [TypeId]: typeof TypeId
  readonly _tag: "Custom"
  readonly name: string
  readonly check: (target: Target) => Effect.Effect<void, DevnetError.DevnetError>
}

/**
 * Any readiness check.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Readiness = LogLine | Rpc | Http | All | Any | Custom

/**
 * How a process ended: its exit code, or the signal that killed it.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Exited {
  readonly pid: number | undefined
  readonly exitCode: number | undefined
  readonly signal: string | undefined
}

/**
 * The process a check runs against.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Target {
  /** The process's name in messages, such as `"anvil"`. */
  readonly process: string
  readonly chain: string | undefined
  readonly logs: Logs.Logs
  /**
   * The URL of a named endpoint (`"rpc"` by default). It may wait, so that a port read from a log line can feed
   * `rpc` and `http` checks.
   */
  readonly endpoint: (name: string) => Effect.Effect<string, DevnetError.DevnetError>
  /** Completes when the process exits, for any reason. */
  readonly exited: Effect.Effect<Exited>
}

/**
 * Checks whether a value is a readiness check.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isReadiness = (u: unknown): u is Readiness => Predicate.hasProperty(u, TypeId)

const Proto = { ...Pipeable.Prototype, [TypeId]: TypeId }

const makeCheck = <A extends Readiness>(fields: Omit<A, typeof TypeId | "pipe">): A =>
  Object.assign(Object.create(Proto), fields)

/**
 * Creates a check that waits for an output line matching `pattern`, on any stream unless `stream` says otherwise.
 *
 * **Details**
 *
 * Lines printed before the check started count: the logs replay their buffer.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const logLine = (
  pattern: RegExp | string,
  options?: { readonly stream?: "stdout" | "stderr" | "any" | undefined }
): LogLine =>
  makeCheck<LogLine>({
    _tag: "LogLine",
    pattern: Predicate.isString(pattern) ? new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : pattern,
    stream: options?.stream ?? "any"
  })

/**
 * Creates a check that polls a JSON-RPC method (`eth_chainId` by default) on an endpoint (`"rpc"` by default)
 * until it returns a result that `expect` accepts.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const rpc = (options?: {
  readonly endpoint?: string | undefined
  readonly method?: string | undefined
  readonly params?: ReadonlyArray<unknown> | undefined
  readonly expect?: ((result: unknown) => boolean) | undefined
}): Rpc =>
  makeCheck<Rpc>({
    _tag: "Rpc",
    endpoint: options?.endpoint ?? "rpc",
    method: options?.method ?? "eth_chainId",
    params: options?.params ?? [],
    expect: options?.expect
  })

/**
 * Creates a check that polls an HTTP path until it answers with `status` (200 by default).
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const http = (options: {
  readonly endpoint?: string | undefined
  readonly path: string
  readonly status?: number | undefined
}): Http =>
  makeCheck<Http>({
    _tag: "Http",
    endpoint: options.endpoint ?? "rpc",
    path: options.path,
    status: options.status ?? 200
  })

/**
 * Creates a check that is ready when every given check is.
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const all = (...checks: NonEmptyReadonlyArray<Readiness>): All => makeCheck<All>({ _tag: "All", checks })

/**
 * Creates a check that is ready when any given check is.
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const any = (...checks: NonEmptyReadonlyArray<Readiness>): Any => makeCheck<Any>({ _tag: "Any", checks })

/**
 * Creates a check from an effect. Its failure is final.
 *
 * **When to use**
 *
 * Use when the other checks cannot express the condition, such as a node that must report the expected
 * hardfork.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const custom = (name: string, check: Custom["check"]): Custom =>
  makeCheck<Custom>({ _tag: "Custom", name, check })

/**
 * Returns a short description of a check, as `StartupTimeout` messages show it.
 *
 * **Example** (Describing a nested check)
 *
 * ```ts import.meta.vitest
 * import { Readiness } from "devnet/effect"
 *
 * const check = Readiness.all(Readiness.logLine(/Listening on/), Readiness.rpc())
 * Readiness.describe(check) // => "all(log /Listening on/, rpc eth_chainId)"
 * ```
 *
 * @stability unstable
 * @category utilities
 * @since 0.0.1
 */
export const describe = (self: Readiness): string => {
  switch (self._tag) {
    case "LogLine":
      return `log ${self.pattern}`
    case "Rpc":
      return `rpc ${self.method}`
    case "Http":
      return `http ${self.path} ${self.status}`
    case "All":
      return `all(${self.checks.map(describe).join(", ")})`
    case "Any":
      return `any(${self.checks.map(describe).join(", ")})`
    case "Custom":
      return self.name
  }
}

/**
 * How long `run` waits by default before failing with `StartupTimeout`.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const Timeout: Context.Reference<Duration.Input> = Context.Reference<Duration.Input>(
  "devnet/Readiness/Timeout",
  { defaultValue: () => "30 seconds" }
)

/**
 * How long `rpc` and `http` checks wait between attempts.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const PollInterval: Context.Reference<Duration.Input> = Context.Reference<Duration.Input>(
  "devnet/Readiness/PollInterval",
  { defaultValue: () => "20 millis" }
)

// One attempt must not eat the whole budget when a socket accepts but never answers.
const attemptTimeout = "2 seconds"

const outputTailLength = 50

// Repeats an attempt until it reports ready. An attempt's failure (connection refused while the process boots, an
// error body, a rejected result) means "not yet"; the timeout in `run` reports the check that never passed.
const pollUntilReady = (attempt: Effect.Effect<boolean, unknown, HttpClient.HttpClient>, interval: Duration.Input) =>
  attempt.pipe(
    Effect.timeout(attemptTimeout),
    Effect.orElseSucceed(() => false),
    Effect.repeat({ until: (ready) => ready, schedule: Schedule.spaced(interval) }),
    Effect.asVoid
  )

const failure = (target: Target, reason: DevnetError.Reason) =>
  new DevnetError.DevnetError({ module: "Readiness", method: "run", chain: target.chain, reason })

const interpret = (
  self: Readiness,
  target: Target,
  interval: Duration.Input
): Effect.Effect<void, DevnetError.DevnetError, HttpClient.HttpClient> => {
  switch (self._tag) {
    case "LogLine":
      return target.logs.lines.pipe(
        Stream.filter((line) => (self.stream === "any" || line.stream === self.stream) && self.pattern.test(line.line)),
        Stream.runHead,
        Effect.flatMap(Option.match({
          onSome: () => Effect.void,
          onNone: () =>
            Effect.fail(failure(
              target,
              new DevnetError.ReadinessFailed({
                process: target.process,
                check: describe(self),
                description: `its logs closed before a line matched ${self.pattern}`
              })
            ))
        }))
      )
    case "Rpc":
      return Effect.flatMap(target.endpoint(self.endpoint), (url) =>
        pollUntilReady(
          Effect.map(jsonRpc.request(url, self.method, self.params), (outcome) =>
            outcome._tag === "Result" && (self.expect === undefined || self.expect(outcome.result))),
          interval
        ))
    case "Http":
      return Effect.flatMap(target.endpoint(self.endpoint), (url) =>
        pollUntilReady(
          Effect.map(
            HttpClient.execute(HttpClientRequest.get(new URL(self.path, url))),
            (response) => response.status === self.status
          ),
          interval
        ))
    case "All":
      return Effect.all(self.checks.map((check) => interpret(check, target, interval)), {
        concurrency: "unbounded",
        discard: true
      })
    case "Any":
      return Effect.raceAll(self.checks.map((check) => interpret(check, target, interval)))
    case "Custom":
      return self.check(target)
  }
}

const runImpl = Effect.fnUntraced(function*(
  self: Readiness,
  target: Target,
  options?: { readonly timeout?: Duration.Input | undefined }
) {
  const timeout = Duration.fromInputUnsafe(options?.timeout ?? (yield* Timeout))
  const interval = yield* PollInterval

  const crashed = Effect.flatMap(
    target.exited,
    (exited) =>
      Effect.flatMap(Logs.tailText(target.logs, outputTailLength), (outputTail) =>
        Effect.fail(failure(
          target,
          new DevnetError.ProcessCrashed({
            process: target.process,
            phase: "Startup",
            pid: exited.pid,
            exitCode: exited.exitCode,
            signal: exited.signal,
            outputTail
          })
        )))
  )

  const timedOut = () =>
    Effect.flatMap(Logs.tailText(target.logs, outputTailLength), (lastOutput) =>
      Effect.fail(failure(
        target,
        new DevnetError.StartupTimeout({
          process: target.process,
          timeoutMillis: Duration.toMillis(timeout),
          check: describe(self),
          lastOutput
        })
      )))

  return yield* Effect.raceFirst(interpret(self, target, interval), crashed).pipe(
    Effect.timeoutOrElse({ duration: timeout, orElse: timedOut })
  )
}, Effect.provideService(Clock.Clock, Clock.Clock.defaultValue()))

/**
 * Waits until a check is ready, failing at once if the process exits first.
 *
 * **Details**
 *
 * - A process exit during the wait fails with `ProcessCrashed`, carrying the last 50 output lines.
 * - When the timeout (`Timeout`, 30 seconds by default) passes first, it fails with `StartupTimeout`, naming the
 *   check and carrying the last 50 output lines.
 * - The whole wait runs on the live clock, so it makes progress inside `it.effect` under `TestClock`.
 *
 * **Gotchas**
 *
 * Do not run it inside the acquisition of `Effect.acquireRelease`, which is uninterruptible: the timeout could not
 * interrupt it.
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const run: {
  (
    target: Target,
    options?: { readonly timeout?: Duration.Input | undefined }
  ): (self: Readiness) => Effect.Effect<void, DevnetError.DevnetError, HttpClient.HttpClient>
  (
    self: Readiness,
    target: Target,
    options?: { readonly timeout?: Duration.Input | undefined }
  ): Effect.Effect<void, DevnetError.DevnetError, HttpClient.HttpClient>
} = dual(
  (args) => isReadiness(args[0]),
  (self: Readiness, target: Target, options?: { readonly timeout?: Duration.Input | undefined }) =>
    runImpl(self, target, options)
)
