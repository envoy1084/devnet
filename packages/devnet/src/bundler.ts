/**
 * A dev bundler behind Promises: an ERC-4337 bundler for any anvil, such as a chain of a running devnet.
 *
 * **Example** (A bundler for a devnet chain)
 *
 * ```ts
 * import { createDevnet, defineDevnet, ethereum } from "devnet"
 * import { createDevBundler } from "devnet/bundler"
 * import { createBundlerClient } from "viem/account-abstraction"
 *
 * await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
 * await using bundler = await createDevBundler({ rpc: devnet.l1 })
 * const client = createBundlerClient({ client: devnet.l1.client, transport: bundler.transport })
 * ```
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Scope from "effect/Scope"
import type { Address, Hash, Transport } from "viem"
import type { RpcUserOperation } from "viem/account-abstraction"

import * as DevBundler from "./effect/DevBundler.ts"
import * as DevnetError from "./effect/DevnetError.ts"
import { settle } from "./promise/internal/runtime.ts"
import type { CallOptions } from "./promise/types.ts"

/**
 * The options of `createDevBundler`: those of `DevBundler.make` in `devnet/effect`, with the chain as a URL or a
 * devnet chain (anything with an `rpcUrl`).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface CreateDevBundlerOptions extends Omit<DevBundler.Options, "rpc"> {
  readonly rpc: string | { readonly rpcUrl: string }
  /** Cancels startup only: it rejects with `signal.reason` and stops what had started. */
  readonly signal?: AbortSignal | undefined
}

/**
 * A running dev bundler. `stop()` (or leaving an `await using` block) stops its HTTP server and bundling.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface DevBundlerHandle extends AsyncDisposable {
  /** The HTTP JSON-RPC endpoint; `undefined` with `http: false`. */
  readonly url: string | undefined
  readonly chainId: number
  readonly entryPoints: DevBundler.Service["entryPoints"]
  /** A viem transport that answers in process, without HTTP. */
  readonly transport: Transport
  /** A JSON-RPC request; bundler errors reject with `UserOperationFailed` and the ERC-7769 code. */
  readonly request: (
    request: { readonly method: string; readonly params?: ReadonlyArray<unknown> | undefined },
    options?: CallOptions
  ) => Promise<unknown>
  /** Bundles every eligible queued op now; the bundle transaction hashes. */
  readonly flush: (options?: CallOptions) => Promise<ReadonlyArray<Hash>>
  readonly setBundling: (mode: DevBundler.Bundling) => Promise<void>
  /** The queued ops in arrival order, for one EntryPoint or all. */
  readonly dumpMempool: (entryPoint?: Address, options?: CallOptions) => Promise<ReadonlyArray<RpcUserOperation>>
  /** Empties the mempool and forgets every op's status. */
  readonly clear: () => Promise<void>
  readonly stop: () => Promise<void>
}

/**
 * Starts a dev bundler on a chain and returns its handle once its EntryPoints are detected and its executors funded.
 *
 * **Details**
 *
 * It serves JSON-RPC over HTTP on `127.0.0.1` and a free port (`url`) unless `http` is `false`, and in process through
 * `transport`. A startup failure rejects with a `DevnetError`. The Effect counterpart is `DevBundler.make` in
 * `devnet/effect`, which can also join a devnet's snapshots and reverts.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const createDevBundler = async (options: CreateDevBundlerOptions): Promise<DevBundlerHandle> => {
  const { rpc, signal, ...rest } = options
  if (signal?.aborted === true) throw signal.reason
  const scope = Effect.runSync(Scope.make())
  const url = typeof rpc === "string" ? rpc : rpc.rpcUrl
  const started = await Effect.runPromiseExit(
    DevBundler.make({ ...rest, rpc: { url } }).pipe(Scope.provide(scope)),
    { signal }
  )
  const context = { id: "bundler", method: "createDevBundler", signal, stopped: false }
  if (Exit.isFailure(started)) {
    await Effect.runPromise(Scope.close(scope, Exit.void))
    // A failed exit always throws.
    return settle(started as Exit.Exit<never, unknown>, context)
  }
  const bundler = started.value
  let stopping: Promise<void> | undefined
  const stop = () => stopping ??= Effect.runPromise(Scope.close(scope, Exit.void))
  const run = async <A>(method: string, effect: Effect.Effect<A, unknown>, call?: CallOptions) => {
    if (stopping !== undefined) {
      throw new DevnetError.DevnetError({
        module: "DevBundler",
        method,
        reason: new DevnetError.Disposed({ devnet: "dev bundler" })
      })
    }
    return settle(await Effect.runPromiseExit(effect, { signal: call?.signal }), {
      ...context,
      method,
      signal: call?.signal
    })
  }
  return {
    url: bundler.url,
    chainId: bundler.chainId,
    entryPoints: bundler.entryPoints,
    transport: bundler.transport,
    request: (request, call) => run(request.method, bundler.request(request), call),
    flush: (call) => run("flush", bundler.flush, call),
    setBundling: (mode) => run("setBundling", bundler.setBundling(mode)),
    dumpMempool: (entryPoint, call) => run("dumpMempool", bundler.dumpMempool(entryPoint), call),
    clear: () => run("clear", bundler.clear),
    stop,
    [Symbol.asyncDispose]: stop
  }
}
