/**
 * Errors raised while managing a devnet.
 *
 * Every failure of the devnet lifecycle (finding binaries, starting nodes,
 * waiting for readiness, using a stopped devnet) is reported as a single
 * `DevnetError`. The wrapper records where the failure happened (`module`,
 * `method` and, when relevant, `chain`) and carries a tagged `reason` that
 * describes what went wrong. Errors raised by viem calls are not wrapped.
 *
 * The `reason` union is open: new reasons are added in minor releases, so
 * match the reasons you handle with `Effect.catchReason` and let the rest
 * propagate instead of matching exhaustively.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Arr from "effect/Array"
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"

const TypeId = "~devnet/effect/DevnetError"

/**
 * A required binary could not be found in any of the searched locations.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class BinaryNotFound extends Data.TaggedError("BinaryNotFound")<{
  readonly binary: string
  readonly searched: ReadonlyArray<string>
  readonly cause?: unknown
}> {
  /**
   * Names the binary and every location that was searched.
   *
   * @since 0.0.1
   */
  override get message() {
    return `${this.binary} not found (searched: ${Arr.join(this.searched, ", ")})`
  }
}

/**
 * A binary was found but its version is outside the supported range.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class VersionUnsupported extends Data.TaggedError("VersionUnsupported")<{
  readonly binary: string
  readonly version: string
  readonly required: string
}> {
  /**
   * Names the binary, the version found and the supported range.
   *
   * @since 0.0.1
   */
  override get message() {
    return `${this.binary} ${this.version} is not supported (requires ${this.required})`
  }
}

/**
 * A process or container did not become ready within its startup timeout.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class StartupTimeout extends Data.TaggedError("StartupTimeout")<{
  readonly process: string
  readonly timeoutMillis: number
  readonly check: string
  readonly lastOutput: ReadonlyArray<string>
}> {
  /**
   * Names the process, the timeout and the readiness check that never passed.
   *
   * @since 0.0.1
   */
  override get message() {
    return `${this.process} not ready after ${this.timeoutMillis}ms (waiting for ${this.check})`
  }
}

/**
 * A process exited unexpectedly, during startup or while running.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class ProcessCrashed extends Data.TaggedError("ProcessCrashed")<{
  readonly process: string
  readonly phase: "Startup" | "Running"
  readonly pid?: number | undefined
  readonly exitCode?: number | undefined
  readonly signal?: string | undefined
  readonly outputTail: ReadonlyArray<string>
}> {
  /**
   * Names the process, how it exited and in which phase.
   *
   * @since 0.0.1
   */
  override get message() {
    const pid = this.pid === undefined ? "" : ` (pid ${this.pid})`
    const exit = this.signal === undefined ? `with code ${this.exitCode ?? "unknown"}` : `on ${this.signal}`
    const phase = this.phase === "Startup" ? "during startup" : "while running"
    return `${this.process}${pid} exited ${exit} ${phase}`
  }
}

/**
 * The requested capability is not available for this chain, engine or backend.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class Unsupported extends Data.TaggedError("Unsupported")<{
  readonly capability: string
  readonly backend?: string | undefined
  readonly engine?: string | undefined
}> {
  /**
   * Names the capability and, when known, the engine or backend lacking it.
   *
   * @since 0.0.1
   */
  override get message() {
    const target = this.engine ?? this.backend
    return target === undefined
      ? `${this.capability} is not supported`
      : `${this.capability} is not supported by ${target}`
  }
}

/**
 * The devnet was used after it had been stopped.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class Disposed extends Data.TaggedError("Disposed")<{
  readonly devnet: string
}> {
  /**
   * Names the devnet that was already stopped.
   *
   * @since 0.0.1
   */
  override get message() {
    return `devnet "${this.devnet}" is disposed`
  }
}

/**
 * Every reason a `DevnetError` can carry.
 *
 * **Details**
 *
 * The union is open: later releases add reasons without a major version bump.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Reason =
  | BinaryNotFound
  | VersionUnsupported
  | StartupTimeout
  | ProcessCrashed
  | Unsupported
  | Disposed

/**
 * The single error type of the devnet lifecycle.
 *
 * **When to use**
 *
 * Use to handle devnet failures from the Effect API, matching the reasons you
 * care about with `Effect.catchReason`.
 *
 * **Details**
 *
 * The wrapper records where the failure happened and delegates its message to
 * the `reason`. When the reason carries a `cause`, it is copied onto the
 * wrapper so stack traces and `Error.cause` chains stay intact.
 *
 * **Example** (Handling one reason)
 *
 * ```ts import.meta.vitest
 * import { Effect } from "effect"
 * import { DevnetError } from "devnet/effect"
 *
 * const failure = new DevnetError.DevnetError({
 *   module: "Anvil",
 *   method: "start",
 *   reason: new DevnetError.BinaryNotFound({ binary: "anvil", searched: ["PATH"] })
 * })
 *
 * const program = Effect.fail(failure).pipe(
 *   Effect.catchReason("DevnetError", "BinaryNotFound", (reason) => Effect.succeed(reason.binary))
 * )
 *
 * Effect.runSync(program) // => "anvil"
 * failure.message // => "anvil not found (searched: PATH)"
 * ```
 *
 * @see {@link isDevnetError} for narrowing unknown values
 *
 * @stability unstable
 * @category errors
 * @since 0.0.1
 */
export class DevnetError extends Data.TaggedError("DevnetError")<{
  readonly module: string
  readonly method: string
  readonly chain?: string | undefined
  readonly reason: Reason
  readonly cause?: unknown
}> {
  constructor(options: {
    readonly module: string
    readonly method: string
    readonly chain?: string | undefined
    readonly reason: Reason
  }) {
    super("cause" in options.reason ? { ...options, cause: options.reason.cause } : options)
  }

  /**
   * Marks this value as a devnet error for runtime guards.
   *
   * @since 0.0.1
   */
  readonly [TypeId]: typeof TypeId = TypeId

  /**
   * The reason's message, prefixed with the chain when one is recorded.
   *
   * @since 0.0.1
   */
  override get message() {
    return this.chain === undefined ? this.reason.message : `[${this.chain}] ${this.reason.message}`
  }
}

/**
 * Returns `true` if a value is a `DevnetError`.
 *
 * **When to use**
 *
 * Use to narrow a caught value, such as a rejection from the Promise API, to
 * `DevnetError`.
 *
 * **Example** (Narrowing a caught value)
 *
 * ```ts import.meta.vitest
 * import { DevnetError } from "devnet/effect"
 *
 * const error = new DevnetError.DevnetError({
 *   module: "Devnet",
 *   method: "chain",
 *   reason: new DevnetError.Disposed({ devnet: "local" })
 * })
 *
 * DevnetError.isDevnetError(error) // => true
 * DevnetError.isDevnetError(new Error("boom")) // => false
 * ```
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isDevnetError = (u: unknown): u is DevnetError => Predicate.hasProperty(u, TypeId)
