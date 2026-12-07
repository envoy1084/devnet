/**
 * Errors thrown by devnet's viem layer. They extend viem's `BaseError`, so code that handles viem errors handles
 * them too.
 *
 * @stability unstable
 * @since 0.0.1
 */
import { BaseError } from "viem"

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
