/**
 * The viem transport of a devnet chain.
 *
 * It sends JSON-RPC over HTTP like viem's `http` transport, with what tests need on top: no retries (a retry would
 * send a raw transaction twice and hide a crashed node), a log of the last calls with secrets redacted, abort
 * signals passed through to the request, and a guard that refuses every request once the devnet is stopped, since
 * its port may already belong to another node. `client.transport.devnet` is the handle with the chain's details.
 *
 * @stability unstable
 * @since 0.0.1
 */
import { type Client, createTransport, type EIP1193RequestFn, http, type LocalAccount, type Transport } from "viem"

import { ClientClosedError, EngineUnsupportedError } from "./errors.ts"
import { forgetLayouts } from "./internal/balanceLayouts.ts"
import { withNodeSponsorship } from "./internal/tempoChain.ts"
import { withTraceOnFailure } from "./internal/traceOnFailure.ts"
import { type AbiRegistry, createAbiRegistry } from "./registry.ts"
import { createRpcLog, type RpcLog } from "./rpcLog.ts"

/**
 * The chain families of devnet, as `devnet/effect`'s `Family` names them.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Family = "ethereum" | "opStack" | "base" | "tempo" | "monad" | "celo" | "custom"

/**
 * Runs around every request of a transport, for tracing; it must call `next` once.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type RequestHook = (
  call: { readonly method: string; readonly params?: unknown },
  next: () => Promise<unknown>
) => Promise<unknown>

/**
 * What a devnet transport knows about its chain, on `client.transport.devnet`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface TransportHandle {
  /** The devnet's identifier; `undefined` for a transport made on its own. */
  readonly devnet: string | undefined
  /** The chain's name in the devnet, such as `"app"`. */
  readonly chain: string
  readonly chainId: number
  readonly family: Family
  /** The node software when it is not anvil, such as `"tempo-node"`: anvil's methods are refused unsent. */
  readonly engine: string | undefined
  readonly rpcUrl: string
  readonly wsUrl: string | undefined
  readonly registry: AbiRegistry
  readonly rpcLog: RpcLog
  readonly closed: boolean
  readonly request: EIP1193RequestFn
  /** The methods of the requests sent and not yet settled, oldest first. */
  readonly inFlight: () => ReadonlyArray<string>
  /** How many times each address (lowercase) is impersonated, so nested impersonations stop once. */
  readonly impersonations: Map<string, number>
  /**
   * Tempo: the account that pays fees for this chain's transactions, client-side (`setFeePayer`); `undefined` leaves
   * sponsorship to the node's `--tempo.fee-payer`.
   */
  readonly feePayer: { current: LocalAccount | undefined }
  /** Stops the transport: every later request throws `ClientClosedError` without being sent. */
  readonly close: () => void
  /**
   * Checks run on every request before it is sent; one that throws refuses the request. Modules add them, such as
   * the relayer's strict interop validation.
   */
  readonly guards: Array<(call: { readonly method: string; readonly params?: unknown }) => Promise<void>>
}

/**
 * A viem transport whose `value.devnet` is the chain's handle.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type DevnetTransport = Transport<"devnet", { readonly devnet: TransportHandle }>

const errorDetails = (error: unknown) => {
  const value = error as { readonly code?: unknown; readonly shortMessage?: unknown; readonly message?: unknown }
  return {
    code: typeof value.code === "number" ? value.code : undefined,
    message: typeof value.shortMessage === "string"
      ? value.shortMessage
      : typeof value.message === "string"
      ? value.message
      : String(error)
  }
}

/**
 * Creates the handle of a devnet transport for a node at `rpcUrl`.
 *
 * **Details**
 *
 * The handle owns the RPC log (200 calls by default) and the ABI registry. `onRequest` runs around every request;
 * the Effect side uses it for per-call spans.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export function makeTransportHandle(parameters: {
  readonly rpcUrl: string
  readonly wsUrl?: string | undefined
  readonly chain: string
  readonly chainId: number
  readonly family?: Family | undefined
  readonly engine?: string | undefined
  readonly devnet?: string | undefined
  readonly registry?: AbiRegistry | undefined
  readonly logSize?: number | undefined
  readonly timeout?: number | undefined
  readonly onRequest?: RequestHook | undefined
}): TransportHandle {
  // A local node's response size is no security boundary, and a state dump easily passes viem's 10 MiB default.
  const inner = http(parameters.rpcUrl, {
    retryCount: 0,
    batch: false,
    timeout: parameters.timeout ?? 30_000,
    maxResponseBodySize: false
  })({ retryCount: 0 }).request
  const rpcLog = createRpcLog(parameters.logSize)
  let closed = false
  const pending = new Map<number, string>()
  let nextRequest = 0
  const guards: TransportHandle["guards"] = []

  const request = (async (args, options) => {
    if (closed) throw new ClientClosedError({ chain: parameters.chain, method: args.method })
    if (parameters.engine !== undefined && /^(anvil|evm|hardhat|tevm)_/.test(args.method)) {
      throw new EngineUnsupportedError({ method: args.method, engine: parameters.engine })
    }
    for (const guard of guards) await guard(args)
    const done = rpcLog.start(args.method, args.params)
    const key = nextRequest++
    pending.set(key, args.method)
    const next = () => inner(args, options)
    try {
      const result = parameters.onRequest === undefined ? await next() : await parameters.onRequest(args, next)
      // The same CREATE address can refer to a different token after a rollback.
      if (args.method === "evm_revert" || args.method === "anvil_reset" || args.method === "anvil_loadState") {
        forgetLayouts(handle)
      }
      done("ok")
      return result
    } catch (error) {
      done(options?.signal?.aborted === true ? "aborted" : "error", errorDetails(error))
      throw error
    } finally {
      pending.delete(key)
    }
  }) as EIP1193RequestFn

  const handle: TransportHandle = {
    devnet: parameters.devnet,
    chain: parameters.chain,
    chainId: parameters.chainId,
    family: parameters.family ?? "ethereum",
    engine: parameters.engine,
    rpcUrl: parameters.rpcUrl,
    wsUrl: parameters.wsUrl,
    registry: parameters.registry ?? createAbiRegistry(),
    rpcLog,
    get closed() {
      return closed
    },
    request,
    inFlight: () => [...pending.values()],
    impersonations: new Map(),
    feePayer: { current: undefined },
    close: () => {
      closed = true
    },
    guards
  }
  return handle
}

/**
 * Creates the viem transport of a handle: no retries, the handle's request, and `value.devnet` set to the handle.
 *
 * **Example** (A client on a devnet chain)
 *
 * ```ts
 * import { createTestClient, publicActions } from "viem"
 * import { foundry } from "viem/chains"
 * import { devnetTransport, makeTransportHandle } from "devnet/viem"
 *
 * const handle = makeTransportHandle({ rpcUrl: "http://127.0.0.1:8545", chain: "l1", chainId: 31337 })
 * const client = createTestClient({ mode: "anvil", chain: foundry, transport: devnetTransport(handle), cacheTime: 0 })
 *   .extend(publicActions)
 *
 * client.transport.devnet.rpcLog.tail(10)
 * ```
 *
 * @stability unstable
 * @category transports
 * @since 0.0.1
 */
export function devnetTransport(
  handle: TransportHandle,
  config?: {
    readonly timeout?: number | undefined
    /**
     * Trace a call or estimate that reverts (`debug_traceCall` on the same state): the decoded trace is attached to the
     * error (`getTrace(error)`) and printed in its message, and the error is rethrown unchanged otherwise. Off by
     * default here; on for the clients a devnet creates.
     */
    readonly traceOnFailure?: boolean | undefined
  }
): DevnetTransport {
  const sponsored = handle.family === "tempo" ? withNodeSponsorship(handle.request) : handle.request
  const request = config?.traceOnFailure === true ? withTraceOnFailure(sponsored, handle.registry) : sponsored
  return () =>
    createTransport({
      key: "devnet",
      name: `devnet:${handle.devnet ?? "-"}/${handle.chain}`,
      type: "devnet",
      // Retries would send a raw transaction twice and hide a crashed node; client settings cannot turn them on.
      retryCount: 0,
      timeout: config?.timeout ?? 30_000,
      request
    }, { devnet: handle })
}

/**
 * Checks whether a client sends through a devnet transport.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export function isDevnetTransport(client: Client): boolean {
  return client.transport.type === "devnet"
}
