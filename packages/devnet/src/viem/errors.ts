/**
 * Errors thrown by devnet's viem layer. They extend viem's `BaseError`, so code that handles viem errors handles
 * them too.
 *
 * @stability unstable
 * @since 0.0.1
 */
import { type Address, BaseError, type Hex, type TransactionReceipt } from "viem"

/**
 * A request through the client of a devnet that was stopped. The node's port may already belong to another
 * process, so the request is never sent.
 *
 * @stability unstable
 * @category errors
 * @since 0.0.1
 */
export class ClientClosedError extends BaseError {
  override name = "ClientClosedError"
  readonly chain: string

  constructor(parameters: { readonly chain: string; readonly method: string }) {
    super(`The client of chain ${parameters.chain} is closed: its devnet was stopped.`, {
      details: `request ${parameters.method} was not sent`
    })
    this.chain = parameters.chain
  }
}

/**
 * A request for a method the chain's node does not have, such as an anvil cheat on the real Tempo node. It is never
 * sent.
 *
 * @stability unstable
 * @category errors
 * @since 0.0.1
 */
export class EngineUnsupportedError extends BaseError {
  override name = "EngineUnsupportedError"
  readonly method: string
  readonly engine: string

  constructor(parameters: { readonly method: string; readonly engine: string }) {
    super(`${parameters.method} is not supported by ${parameters.engine}.`, {
      details: "the node has no anvil cheats, snapshots or mining control"
    })
    this.method = parameters.method
    this.engine = parameters.engine
  }
}

/**
 * An interop message the relayer's strict validation refused before it was sent: its identifier names a chain outside
 * the dependency set, or no log on the source chain matches it.
 *
 * @stability unstable
 * @category errors
 * @since 0.0.1
 */
export class InvalidInteropMessageError extends BaseError {
  override name = "InvalidInteropMessageError"
  readonly check:
    | "unknown-source-chain"
    | "not-in-dependency-set"
    | "log-missing"
    | "timestamp-mismatch"
    | "payload-mismatch"
  readonly messageHash: Hex

  constructor(parameters: {
    readonly check: InvalidInteropMessageError["check"]
    readonly messageHash: Hex
    readonly detail: string
  }) {
    super(`The interop message ${parameters.messageHash} is invalid (${parameters.check}).`, {
      details: parameters.detail
    })
    this.check = parameters.check
    this.messageHash = parameters.messageHash
  }
}

/**
 * A devnet action that could not do what was asked: a transaction that was never mined, an impersonation that
 * failed, or invalid parameters.
 *
 * @stability unstable
 * @category errors
 * @since 0.0.1
 */
export class DevnetActionError extends BaseError {
  override name = "DevnetActionError"
  readonly kind: "NotMined" | "Impersonation" | "InvalidParameters"

  constructor(parameters: {
    readonly kind: "NotMined" | "Impersonation" | "InvalidParameters"
    readonly message: string
    readonly hint?: string | undefined
    readonly cause?: Error | undefined
  }) {
    super(parameters.message, {
      cause: parameters.cause,
      metaMessages: parameters.hint === undefined ? undefined : [parameters.hint]
    })
    this.kind = parameters.kind
  }
}

/**
 * The deepest call frame of a reverted transaction, decoded with the ABI registry.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface RevertFrame {
  /** The contract that reverted. */
  readonly to: Address
  /** Its label in the ABI registry. */
  readonly label: string | undefined
  /** The function called on it, when its ABI is registered. */
  readonly functionName: string | undefined
  /** The custom error, `"Error"` or `"Panic"`, when the revert data decodes. */
  readonly errorName: string | undefined
  readonly args: ReadonlyArray<unknown> | undefined
  /** The message of `Error(string)`, or what a panic code means. */
  readonly reason: string | undefined
  /** The raw revert data. */
  readonly data: Hex | undefined
  /** How many calls deep the frame is; the transaction's own call is 0. */
  readonly depth: number
}

const formatArgument = (argument: unknown): string =>
  typeof argument === "bigint" ? String(argument) : typeof argument === "string" ? argument : JSON.stringify(argument)

const describeRevert = (frame: RevertFrame): string => {
  const target = frame.label ?? frame.to
  const call = frame.functionName === undefined ? target : `${target}.${frame.functionName}`
  const revert = frame.errorName === undefined
    ? frame.reason ?? frame.data ?? "without a reason"
    : frame.errorName === "Error" || frame.errorName === "Panic"
    ? `${frame.errorName}: ${frame.reason}`
    : `${frame.errorName}(${(frame.args ?? []).map(formatArgument).join(", ")})`
  return `${call}: ${revert}`
}

/**
 * A transaction sent by `send` was mined and reverted. `frame` is the deepest failing call, decoded; it is
 * `undefined` when the transaction could not be traced, and the revert is still reported.
 *
 * @stability unstable
 * @category errors
 * @since 0.0.1
 */
export class TransactionRevertedError extends BaseError {
  override name = "TransactionRevertedError"
  readonly receipt: TransactionReceipt
  readonly frame: RevertFrame | undefined

  constructor(parameters: {
    readonly receipt: TransactionReceipt
    readonly frame: RevertFrame | undefined
    readonly cause?: Error | undefined
  }) {
    super(
      parameters.frame === undefined
        ? `Transaction ${parameters.receipt.transactionHash} reverted.`
        : `Transaction reverted: ${describeRevert(parameters.frame)}`,
      {
        cause: parameters.cause,
        metaMessages: [`hash: ${parameters.receipt.transactionHash}`, `block: ${parameters.receipt.blockNumber}`]
      }
    )
    this.receipt = parameters.receipt
    this.frame = parameters.frame
  }
}

/**
 * `fundErc20` could not set the balance with any strategy.
 *
 * @stability unstable
 * @category errors
 * @since 0.0.1
 */
export class FundingFailedError extends BaseError {
  override name = "FundingFailedError"
  readonly token: Address
  readonly holder: Address
  readonly tried: ReadonlyArray<string>

  constructor(
    parameters: { readonly token: Address; readonly holder: Address; readonly tried: ReadonlyArray<string> }
  ) {
    super(`Could not set the ${parameters.token} balance of ${parameters.holder}.`, {
      details: `tried ${parameters.tried.join(", ")}`
    })
    this.token = parameters.token
    this.holder = parameters.holder
    this.tried = parameters.tried
  }
}

/**
 * An artifact that cannot be used: a missing or malformed file, no creation bytecode, or an ABI that no longer matches
 * the one pinned for it.
 *
 * @stability unstable
 * @category errors
 * @since 0.0.1
 */
export class ArtifactInvalidError extends BaseError {
  override name = "ArtifactInvalidError"
  readonly path: string | undefined
  readonly issue: string

  constructor(
    parameters: { readonly path?: string | undefined; readonly issue: string; readonly cause?: Error | undefined }
  ) {
    super(`The artifact${parameters.path === undefined ? "" : ` ${parameters.path}`} ${parameters.issue}.`, {
      cause: parameters.cause
    })
    this.path = parameters.path
    this.issue = parameters.issue
  }
}

/**
 * Bytecode that still has library placeholders: the libraries it needs were not given, or a bare library name
 * matched several.
 *
 * @stability unstable
 * @category errors
 * @since 0.0.1
 */
export class UnlinkedBytecodeError extends BaseError {
  override name = "UnlinkedBytecodeError"
  readonly missing: ReadonlyArray<string>
  readonly ambiguous: ReadonlyArray<string>

  constructor(
    parameters: { readonly missing: ReadonlyArray<string>; readonly ambiguous?: ReadonlyArray<string> | undefined }
  ) {
    const ambiguous = parameters.ambiguous ?? []
    super("The bytecode needs libraries linked.", {
      metaMessages: [
        ...(parameters.missing.length === 0 ? [] : [`Missing: ${parameters.missing.join(", ")}`]),
        ...(ambiguous.length === 0 ? [] : [`Ambiguous (name them as "File.sol:Library"): ${ambiguous.join(", ")}`])
      ]
    })
    this.missing = parameters.missing
    this.ambiguous = ambiguous
  }
}

/**
 * A deploy that could not happen as asked: the deterministic deployer is not on the chain, a CREATE2 deploy left no
 * code at its address, or an artifact cannot be etched (immutables its constructor would set, no runtime code).
 *
 * @stability unstable
 * @category errors
 * @since 0.0.1
 */
export class DeployError extends BaseError {
  override name = "DeployError"
  readonly kind: "DeployerMissing" | "NoCode" | "Immutables" | "NoRuntimeCode"
  readonly address: Address | undefined

  constructor(parameters: {
    readonly kind: "DeployerMissing" | "NoCode" | "Immutables" | "NoRuntimeCode"
    readonly message: string
    readonly address?: Address | undefined
    readonly hint?: string | undefined
  }) {
    super(parameters.message, { metaMessages: parameters.hint === undefined ? undefined : [parameters.hint] })
    this.kind = parameters.kind
    this.address = parameters.address
  }
}

/**
 * The node cannot trace: it lacks the `debug_` method or the tracer asked for.
 *
 * @stability unstable
 * @category errors
 * @since 0.0.1
 */
export class TraceUnavailableError extends BaseError {
  override name = "TraceUnavailableError"
  readonly method: string

  constructor(parameters: { readonly method: string; readonly cause?: Error | undefined }) {
    super(`The node cannot trace with ${parameters.method}.`, { cause: parameters.cause })
    this.method = parameters.method
  }
}

/**
 * A block-level reading of a transaction's effect is not possible: other transactions share its block.
 *
 * @stability unstable
 * @category errors
 * @since 0.0.1
 */
export class MultipleTransactionsInBlockError extends BaseError {
  override name = "MultipleTransactionsInBlockError"
  readonly blockNumber: bigint
  readonly count: number

  constructor(parameters: { readonly blockNumber: bigint; readonly count: number }) {
    super(
      `Block ${parameters.blockNumber} has ${parameters.count} transactions; the change of one cannot be read alone.`,
      {
        metaMessages: ["Send the transaction alone in its block, or assert on its Transfer events."]
      }
    )
    this.blockNumber = parameters.blockNumber
    this.count = parameters.count
  }
}
