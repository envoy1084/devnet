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
import * as Str from "effect/String"

const TypeId = "~devnet/effect/DevnetError"

const withHint = (message: string, hint: string | undefined) => hint === undefined ? message : `${message}; ${hint}`

const digestPrefix = (digest: string | undefined) => digest === undefined ? "unknown" : `${digest.slice(0, 4)}…`

const formatArgument = (argument: unknown): string =>
  Predicate.isString(argument) || Predicate.isBigInt(argument) ? String(argument) : JSON.stringify(argument)

const modulePhases = {
  Setup: "setup",
  Load: "load",
  AfterLoad: "after load",
  Expose: "expose",
  Start: "start",
  Attach: "attach"
} as const

const relayPhases = {
  decode: "decoding",
  validate: "validation",
  plan: "planning its delivery",
  deliver: "delivery",
  timeout: "waiting",
  loop: "flushing"
} as const

const containerPhases = {
  pull: "while pulling",
  create: "while creating",
  start: "while starting",
  readiness: "while waiting for readiness",
  exited: "before it was ready",
  unhealthy: "its health check failing",
  running: "while running",
  exec: "while running a command in it",
  network: "while setting up its network",
  volume: "while setting up its volume",
  "compose-config": "while reading the compose project",
  "compose-up": "while starting the compose project",
  "compose-down": "while stopping the compose project"
} as const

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
  readonly hint?: string | undefined
  readonly cause?: unknown
}> {
  /**
   * Names the binary, every location that was searched and, when known, how to install it.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return withHint(`${this.binary} not found (searched: ${Arr.join(this.searched, ", ")})`, this.hint)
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
  readonly hint?: string | undefined
}> {
  /**
   * Names the binary, the version found, the supported range and, when known, how to install it.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return withHint(`${this.binary} ${this.version} is not supported (requires ${this.required})`, this.hint)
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
  override get message(): string {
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
  readonly cause?: unknown
}> {
  /**
   * Names the process, how it exited and in which phase.
   *
   * @since 0.0.1
   */
  override get message(): string {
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
  override get message(): string {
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
  override get message(): string {
    return `devnet "${this.devnet}" is disposed`
  }
}

/**
 * A pinned binary could not be downloaded, its checksum did not match, or its archive could not be extracted.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class BinaryDownloadFailed extends Data.TaggedError("BinaryDownloadFailed")<{
  readonly binary: string
  readonly version: string
  readonly host: string
  readonly stage: "Download" | "Checksum" | "Extract"
  readonly expected?: string | undefined
  readonly actual?: string | undefined
  readonly cause?: unknown
}> {
  /**
   * Names the binary, the host and the stage that failed.
   *
   * @since 0.0.1
   */
  override get message(): string {
    const subject = `${this.binary} ${this.version}`
    switch (this.stage) {
      case "Download":
        return `${subject} download from ${this.host} failed`
      case "Checksum":
        return `${subject} checksum mismatch from ${this.host} (expected ${digestPrefix(this.expected)}, got ${
          digestPrefix(this.actual)
        })`
      case "Extract":
        return `${subject} from ${this.host} could not be extracted`
    }
  }
}

/**
 * A readiness check decided that a started process can never become ready, such as a node reporting the wrong hardfork.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class ReadinessFailed extends Data.TaggedError("ReadinessFailed")<{
  readonly process: string
  readonly check: string
  readonly description: string
  readonly cause?: unknown
}> {
  /**
   * Names the process and why it cannot become ready.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `${this.process}: ${this.description}`
  }
}

/**
 * A fixed port could not be bound because another process holds it.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class PortUnavailable extends Data.TaggedError("PortUnavailable")<{
  readonly host: string
  readonly port: number
  readonly cause?: unknown
}> {
  /**
   * Names the port and host.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `port ${this.port} on ${this.host} is in use`
  }
}

/**
 * A configuration value is invalid or conflicts with another one.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class InvalidConfig extends Data.TaggedError("InvalidConfig")<{
  readonly path: string
  readonly description: string
}> {
  /**
   * Names the configuration path and the problem.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `${this.path}: ${this.description}`
  }
}

/**
 * The resolved anvil binary was built without the chain family a chain needs.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class FamilyUnavailable extends Data.TaggedError("FamilyUnavailable")<{
  readonly family: string
  readonly binary: string
  readonly version: string
}> {
  /**
   * Names the family, the anvil version and its path.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `family "${this.family}" is not available in anvil ${this.version} at ${this.binary}`
  }
}

/**
 * The RPC endpoint a chain forks from could not be reached.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class ForkUnavailable extends Data.TaggedError("ForkUnavailable")<{
  readonly host: string
  readonly cause?: unknown
}> {
  /**
   * Names the fork host, never its full URL.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `fork RPC at ${this.host} is unreachable`
  }
}

/**
 * A JSON-RPC request made by devnet itself returned an error.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class RpcFailed extends Data.TaggedError("RpcFailed")<{
  readonly method: string
  readonly code?: number | undefined
  readonly description: string
  readonly cause?: unknown
}> {
  /**
   * Names the method, the JSON-RPC error code and its message.
   *
   * @since 0.0.1
   */
  override get message(): string {
    const code = this.code === undefined ? "" : ` with ${this.code}`
    return `${this.method} failed${code}: ${this.description}`
  }
}

/**
 * A request made by devnet itself could not reach a node or sidecar.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class TransportFailed extends Data.TaggedError("TransportFailed")<{
  readonly host: string
  readonly description: string
  readonly cause?: unknown
}> {
  /**
   * Names the host and the transport failure.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `request to ${this.host} failed: ${this.description}`
  }
}

/**
 * A contract call made by devnet, such as a deployment or a module's setup call, reverted.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class ContractReverted extends Data.TaggedError("ContractReverted")<{
  readonly address?: string | undefined
  readonly label?: string | undefined
  readonly functionName?: string | undefined
  readonly errorName?: string | undefined
  readonly args?: ReadonlyArray<unknown> | undefined
  readonly reason?: string | undefined
  readonly data?: string | undefined
  readonly trace?: string | undefined
  readonly cause?: unknown
}> {
  /**
   * Names the call, the decoded revert and, when known, where it reverted.
   *
   * @since 0.0.1
   */
  override get message(): string {
    const target = this.label ?? this.address ?? "contract"
    const call = this.functionName === undefined ? target : `${target}.${this.functionName}`
    const revert = this.errorName === undefined
      ? this.reason ?? this.data ?? "without a reason"
      : `${this.errorName}(${Arr.join(Arr.map(this.args ?? [], formatArgument), ", ")})`
    const at = this.trace === undefined ? "" : ` at ${this.trace}`
    return `${call} reverted: ${revert}${at}`
  }
}

/**
 * A node refused a transaction before running it: the sender cannot pay, or its nonce, gas or fee cap is wrong.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class TransactionRejected extends Data.TaggedError("TransactionRejected")<{
  readonly kind: "InsufficientFunds" | "NonceTooLow" | "NonceTooHigh" | "IntrinsicGasTooLow" | "FeeCapTooLow" | "Other"
  readonly description: string
  readonly cause?: unknown
}> {
  /**
   * Names why the transaction was rejected.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `transaction rejected: ${this.description}`
  }
}

/**
 * A viem call failed in a way no other reason describes, such as invalid parameters caught before any request.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class ViemFailed extends Data.TaggedError("ViemFailed")<{
  /** The viem error's `name`, such as `"InvalidAddressError"`. */
  readonly errorName: string
  readonly description: string
  readonly cause?: unknown
}> {
  /**
   * Names the viem error and its short message.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `${this.errorName}: ${this.description}`
  }
}

/**
 * An operation that waits on a chain or a sidecar did not finish within its timeout.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class OperationTimeout extends Data.TaggedError("OperationTimeout")<{
  readonly operation: string
  readonly timeoutMillis: number
}> {
  /**
   * Names the operation and the timeout.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `${this.operation} timed out after ${this.timeoutMillis}ms`
  }
}

/**
 * A module failed while setting up, loading, or exposing its helpers on a chain.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class ModuleFailed extends Data.TaggedError("ModuleFailed")<{
  readonly module: string
  readonly chain?: string | undefined
  readonly phase: "Setup" | "Load" | "AfterLoad" | "Expose" | "Start" | "Attach"
  readonly cause: unknown
}> {
  /**
   * Names the module, the phase and the chain.
   *
   * @since 0.0.1
   */
  override get message(): string {
    const chain = this.chain === undefined ? "" : ` on chain ${this.chain}`
    return `module "${this.module}" failed during ${modulePhases[this.phase]}${chain}`
  }
}

/**
 * A contract deployment requested by a module failed.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class DeployFailed extends Data.TaggedError("DeployFailed")<{
  readonly label: string
  readonly module?: string | undefined
  readonly cause?: unknown
}> {
  /**
   * Names the contract label and the module that deployed it.
   *
   * @since 0.0.1
   */
  override get message(): string {
    const module = this.module === undefined ? "" : ` (module ${this.module})`
    return `deploying "${this.label}"${module} failed`
  }
}

/**
 * A deterministic deployment landed at a different address than expected.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class AddressMismatch extends Data.TaggedError("AddressMismatch")<{
  readonly label: string
  readonly expected: string
  readonly actual: string
}> {
  /**
   * Names the contract and both addresses.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `${this.label} deployed at ${this.actual}, expected ${this.expected}`
  }
}

/**
 * The code at a known address does not match the expected code hash.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class CodeMismatch extends Data.TaggedError("CodeMismatch")<{
  readonly label: string
  readonly address: string
  readonly expected: string
  readonly actual: string
}> {
  /**
   * Names the contract, its address and both code hashes.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `${this.label} at ${this.address} has code hash ${this.actual}, expected ${this.expected}`
  }
}

/**
 * A compiled contract artifact could not be read or used.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class ArtifactInvalid extends Data.TaggedError("ArtifactInvalid")<{
  readonly path: string
  readonly contract?: string | undefined
  readonly description: string
  readonly cause?: unknown
}> {
  /**
   * Names the artifact and the problem.
   *
   * @since 0.0.1
   */
  override get message(): string {
    const contract = this.contract === undefined ? "" : ` (${this.contract})`
    return `${this.path}${contract}: ${this.description}`
  }
}

/**
 * A saved state file cannot be loaded into this devnet.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class StateInvalid extends Data.TaggedError("StateInvalid")<{
  readonly path: string
  readonly field: string
  readonly description: string
}> {
  /**
   * Names the state file, the field and the problem.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `${this.path}: ${this.field} ${this.description}`
  }
}

/**
 * A snapshot id does not exist on the chain, usually because it was already reverted to.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class SnapshotNotFound extends Data.TaggedError("SnapshotNotFound")<{
  readonly chain: string
  readonly id: string
}> {
  /**
   * Names the snapshot and the chain.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `snapshot ${this.id} of ${this.chain} does not exist: it was released, or a revert to an earlier snapshot or a reset dropped it`
  }
}

/**
 * A participant of test isolation (a chain, bundler or relayer) failed to snapshot, revert, reset or restore.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class IsolationFailed extends Data.TaggedError("IsolationFailed")<{
  readonly participant: string
  readonly operation: "Snapshot" | "Revert" | "Reset" | "Restore" | "Quiesce" | "Verify"
  /** What went wrong, such as the requests still in flight. */
  readonly detail?: string | undefined
  readonly cause?: unknown
}> {
  /**
   * Names the participant, the operation and, when known, what went wrong.
   *
   * @since 0.0.1
   */
  override get message(): string {
    const detail = this.detail === undefined ? "" : `: ${this.detail}`
    return `isolation participant ${this.participant} failed to ${Str.toLowerCase(this.operation)}${detail}`
  }
}

/**
 * An ERC-20 balance or allowance could not be set by any strategy.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class FundingFailed extends Data.TaggedError("FundingFailed")<{
  readonly token: string
  readonly holder: string
  /** The strategies tried, in order. */
  readonly tried: ReadonlyArray<string>
  readonly cause?: unknown
}> {
  /**
   * Names the token, the holder and the strategies tried.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `could not fund ${this.holder} with ${this.token} (tried ${Arr.join(this.tried, ", ")})`
  }
}

/**
 * A clock move would take a chain back in time: anvil's block timestamps only increase.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class ClockBackwards extends Data.TaggedError("ClockBackwards")<{
  readonly chain: string
  /** The chain's latest block timestamp, in seconds. */
  readonly latest: bigint
  /** The timestamp asked for, in seconds. */
  readonly target: bigint
}> {
  /**
   * Names the chain, its latest timestamp and the target.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `chain ${this.chain} is already at ${this.latest}, past ${this.target}`
  }
}

/**
 * A chain's clock is not at the time devnet set it to.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class ClockDiverged extends Data.TaggedError("ClockDiverged")<{
  readonly chain: string
  readonly expected: bigint
  readonly actual: bigint
}> {
  /**
   * Names the chain and both timestamps, in seconds.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `chain ${this.chain} is at ${this.actual}, expected ${this.expected}`
  }
}

/**
 * A user operation was rejected by the bundler or reverted on chain.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class UserOperationFailed extends Data.TaggedError("UserOperationFailed")<{
  readonly userOpHash?: string | undefined
  readonly entryPoint?: string | undefined
  readonly code?: number | undefined
  readonly reason?: string | undefined
  /** The revert data behind the reason, when the EntryPoint gave any. */
  readonly data?: string | undefined
  readonly cause?: unknown
}> {
  /**
   * Names the user operation, the bundler's error code and its reason.
   *
   * @since 0.0.1
   */
  override get message(): string {
    const subject = this.userOpHash === undefined ? "user operation" : `user operation ${this.userOpHash}`
    const outcome = this.code === undefined ? "failed" : `rejected (${this.code})`
    const reason = this.reason === undefined ? "" : `: ${this.reason}`
    return `${subject} ${outcome}${reason}`
  }
}

/**
 * A user operation was included, but its call reverted: the EntryPoint emitted `UserOperationEvent` with
 * `success: false`. `reason` is the revert data, `decoded` its error by name when an ABI devnet knows declares it.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class UserOperationReverted extends Data.TaggedError("UserOperationReverted")<{
  readonly userOpHash: string
  readonly transactionHash?: string | undefined
  readonly reason?: string | undefined
  readonly decoded?: string | undefined
}> {
  /**
   * Names the user operation and its decoded error, or its revert data.
   *
   * @since 0.0.1
   */
  override get message(): string {
    const why = this.decoded ?? this.reason
    return `user operation ${this.userOpHash} reverted${why === undefined || why === "0x" ? "" : `: ${why}`}`
  }
}

/**
 * A bundler failed an operation devnet asked of it, such as restarting after a revert.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class BundlerFailed extends Data.TaggedError("BundlerFailed")<{
  readonly bundler: string
  readonly operation: string
  readonly description: string
  readonly cause?: unknown
}> {
  /**
   * Names the bundler, the operation and the failure.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `${this.bundler}: ${this.operation} failed: ${this.description}`
  }
}

/**
 * A cross-chain message could not be relayed: its route could not decode, validate or plan it, its delivery failed
 * or reverted (with the decoded revert), a wait timed out, or a flush did not settle.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class RelayFailed extends Data.TaggedError("RelayFailed")<{
  readonly route: string
  /** The message, when one is concerned. */
  readonly messageId?: string | undefined
  readonly phase: keyof typeof relayPhases
  readonly detail: string
  /** The reverting frame of a delivery: its selector, and its error name and arguments when an ABI knows it. */
  readonly revert?: {
    readonly selector?: string | undefined
    readonly name?: string | undefined
    readonly args?: ReadonlyArray<unknown> | undefined
    /** The revert data, selector included. */
    readonly data?: string | undefined
  } | undefined
  readonly cause?: unknown
}> {
  /**
   * Names the route, the message, the phase and what went wrong.
   *
   * @since 0.0.1
   */
  override get message(): string {
    const id = this.messageId === undefined ? "" : ` message ${this.messageId}`
    return `route ${this.route}:${id} failed at ${relayPhases[this.phase]}: ${this.detail}`
  }
}

/**
 * A message failed the relayer's validation, such as an interop identifier naming a chain outside the dependency set.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class InvalidMessage extends Data.TaggedError("InvalidMessage")<{
  readonly route: string
  readonly messageId: string
  readonly check:
    | "unknown-source-chain"
    | "not-in-dependency-set"
    | "log-missing"
    | "timestamp-mismatch"
    | "payload-mismatch"
  readonly detail: string
}> {
  /**
   * Names the route, the message and the check it failed.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `route ${this.route}: message ${this.messageId} is invalid (${this.check}): ${this.detail}`
  }
}

/**
 * A Docker container failed to pull, start, become ready, or keep running.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class ContainerFailed extends Data.TaggedError("ContainerFailed")<{
  readonly phase: keyof typeof containerPhases
  readonly image?: string | undefined
  readonly container?: string | undefined
  readonly exitCode?: number | undefined
  /** The Engine's HTTP status, when it answered with an error. */
  readonly status?: number | undefined
  /** The last lines the container logged, redacted. */
  readonly logs: ReadonlyArray<string>
  readonly detail?: string | undefined
  readonly cause?: unknown
}> {
  /**
   * Names the image (or container), how it failed, in which phase, and the Engine's detail.
   *
   * @since 0.0.1
   */
  override get message(): string {
    const subject = this.image ?? this.container ?? "compose project"
    const outcome = this.exitCode === undefined ? "failed" : `exited (status ${this.exitCode})`
    const detail = this.detail === undefined ? "" : `: ${this.detail}`
    return `container ${subject} ${outcome} ${containerPhases[this.phase]}${detail}`
  }
}

/**
 * No Docker Engine could be reached on any known socket.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class DockerUnavailable extends Data.TaggedError("DockerUnavailable")<{
  readonly detail: "no-socket" | "ping-failed" | "api-too-old" | "unsupported-host" | "compose-missing"
  readonly socket?: string | undefined
  /** Every socket tried, with why it was skipped. */
  readonly tried: ReadonlyArray<string>
  readonly hint?: string | undefined
  readonly cause?: unknown
}> {
  /**
   * Says why no Engine could be used, every socket tried, and what to do.
   *
   * @since 0.0.1
   */
  override get message(): string {
    const why = {
      "no-socket": "Docker Engine not reachable",
      "ping-failed": `Docker Engine at ${this.socket} did not answer`,
      "api-too-old": `Docker Engine at ${this.socket} is too old`,
      "unsupported-host": "the Docker host is not a unix socket",
      "compose-missing": "docker compose is not installed"
    }[this.detail]
    const tried = this.tried.length === 0 ? "" : ` (tried ${Arr.join(this.tried, ", ")})`
    const hint = this.hint === undefined ? "" : `; ${this.hint}`
    return `${why}${tried}${hint}`
  }
}

/**
 * An optional package a feature needs is not installed.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class PackageMissing extends Data.TaggedError("PackageMissing")<{
  readonly package: string
  readonly feature: string
  readonly range?: string | undefined
}> {
  /**
   * Names the package, the feature that needs it and what to install.
   *
   * @since 0.0.1
   */
  override get message(): string {
    const install = this.range === undefined ? this.package : `${this.package}@${this.range}`
    return `${this.package} is required for ${this.feature}; install ${install}`
  }
}

/**
 * Starting another instance would exceed the configured resource budget.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class ResourceExhausted extends Data.TaggedError("ResourceExhausted")<{
  readonly resource: "Instances" | "Cost" | "Memory"
  readonly limit: number
  readonly requested: number
}> {
  /**
   * Names the resource, the request and the limit.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `resource budget exhausted: requested ${
      Str.toLowerCase(this.resource)
    } ${this.requested}, limit ${this.limit}`
  }
}

/**
 * An operation was cancelled through an `AbortSignal`.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class Aborted extends Data.TaggedError("Aborted")<{
  readonly reason?: unknown
}> {
  /**
   * Uses the abort reason's message when it has one.
   *
   * @since 0.0.1
   */
  override get message(): string {
    if (Predicate.isString(this.reason)) return this.reason
    if (this.reason instanceof Error) return this.reason.message
    return "aborted"
  }
}

/**
 * A third-party module failed with its own tagged failure.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class ExtensionFailed extends Data.TaggedError("ExtensionFailed")<{
  readonly module: string
  readonly tag: string
  readonly description: string
  readonly cause?: unknown
}> {
  /**
   * Names the module, its failure tag and the description.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `${this.module}: ${this.tag}: ${this.description}`
  }
}

/**
 * A captured state answers a sample call differently from the chain it was captured from: the samples did not cover
 * a slot the call reads, or the result depends on time.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class CaptureMismatch extends Data.TaggedError("CaptureMismatch")<{
  readonly sample: string
  readonly expected: { readonly status: "success" | "reverted"; readonly data: string }
  readonly actual: { readonly status: "success" | "reverted"; readonly data: string }
}> {
  /**
   * Names the sample and both outcomes.
   *
   * @since 0.0.1
   */
  override get message(): string {
    const show = (outcome: { readonly status: string; readonly data: string }) =>
      `${outcome.status} ${outcome.data.length > 74 ? `${outcome.data.slice(0, 74)}…` : outcome.data}`
    return `sample "${this.sample}" gives ${show(this.actual)} on the capture, ${show(this.expected)} on its source`
  }
}

/**
 * A CCIP-Read lookup that a capture's replay has no recorded answer for: the lookup fails instead of reaching the
 * gateway, unless the capture sets `ccipRead: { network: true }`.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.6
 */
export class GatewayUnrecorded extends Data.TaggedError("GatewayUnrecorded")<{
  /** The gateway URLs the contract named. */
  readonly urls: ReadonlyArray<string>
  /** The contract that asked. */
  readonly sender: string
  /** The calldata sent to the gateway. */
  readonly data: string
}> {
  /**
   * Names the URLs, the sender and the calldata.
   *
   * @since 0.0.6
   */
  override get message(): string {
    return `no recorded CCIP-Read answer for ${this.urls.join(", ")} from ${this.sender} with data ${this.data}`
  }
}

/**
 * An installed package does not match the files devnet patches: another version, or a modified file, so a patch
 * would not apply as pinned.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class PatchFailed extends Data.TaggedError("PatchFailed")<{
  readonly target: string
  readonly version: string
  readonly file: string
  readonly expected: string
  readonly actual: string
  readonly hint?: string | undefined
}> {
  /**
   * Names the package, the file and both hashes.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return withHint(
      `${this.target}@${this.version}: ${this.file} has sha256 ${this.actual}, expected ${this.expected}`,
      this.hint
    )
  }
}

/**
 * A bundler could not catch up with a chain that reverted: its reset or its restart failed.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class BundlerResyncFailed extends Data.TaggedError("BundlerResyncFailed")<{
  readonly kind: "alto" | "rundler"
  readonly mode: "reset" | "restart"
  readonly detail: string
  readonly cause?: unknown
}> {
  /**
   * Names the bundler, the mode and what failed.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `${this.kind}: ${this.mode} after a revert failed: ${this.detail}`
  }
}

/**
 * A devnet service was used without the layer that provides it, such as `Devnet.chain(Local, "l1")` outside
 * `Devnet.layer(Local)` or `DevnetTest.layer(Local)`.
 *
 * @see {@link DevnetError} for the wrapper that carries this reason
 *
 * @stability unstable
 * @category reasons
 * @since 0.0.1
 */
export class NotProvided extends Data.TaggedError("NotProvided")<{
  /** The call that needed the service, such as `Devnet.chain(Local, "l1")`. */
  readonly service: string
  /** The devnet's identifier. */
  readonly devnet: string
  /** The declaration, as its class name or `Devnet.make("id")`. */
  readonly declaration: string
}> {
  /**
   * Names the call, the devnet and the layer to provide.
   *
   * @since 0.0.1
   */
  override get message(): string {
    return `${this.service} of devnet "${this.devnet}" is not provided: provide Devnet.layer(${this.declaration}), or run the test in DevnetTest.layer(${this.declaration})`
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
  | BinaryDownloadFailed
  | StartupTimeout
  | ProcessCrashed
  | ReadinessFailed
  | PortUnavailable
  | InvalidConfig
  | FamilyUnavailable
  | ForkUnavailable
  | RpcFailed
  | TransportFailed
  | ContractReverted
  | TransactionRejected
  | ViemFailed
  | OperationTimeout
  | ModuleFailed
  | DeployFailed
  | AddressMismatch
  | CodeMismatch
  | ArtifactInvalid
  | StateInvalid
  | SnapshotNotFound
  | IsolationFailed
  | ClockDiverged
  | ClockBackwards
  | FundingFailed
  | UserOperationFailed
  | UserOperationReverted
  | BundlerFailed
  | RelayFailed
  | InvalidMessage
  | ContainerFailed
  | DockerUnavailable
  | PackageMissing
  | ResourceExhausted
  | Aborted
  | ExtensionFailed
  | CaptureMismatch
  | GatewayUnrecorded
  | PatchFailed
  | BundlerResyncFailed
  | Unsupported
  | Disposed
  | NotProvided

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
 * **Example** (Handling several reasons with a default)
 *
 * ```ts import.meta.vitest
 * import { Effect } from "effect"
 * import { DevnetError } from "devnet/effect"
 *
 * const failure = new DevnetError.DevnetError({
 *   module: "Ports",
 *   method: "check",
 *   reason: new DevnetError.PortUnavailable({ host: "127.0.0.1", port: 8545 })
 * })
 *
 * const program = Effect.fail(failure).pipe(
 *   Effect.catchReasons("DevnetError", {
 *     PortUnavailable: (reason) => Effect.succeed(`busy ${reason.port}`),
 *     BinaryNotFound: () => Effect.succeed("install anvil")
 *   }, () => Effect.succeed("unexpected"))
 * )
 *
 * Effect.runSync(program) // => "busy 8545"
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
  override get message(): string {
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
