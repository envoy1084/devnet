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
import * as Deferred from "effect/Deferred"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as ManagedRuntime from "effect/ManagedRuntime"
import * as Scope from "effect/Scope"
import type { Address, Hash, Transport } from "viem"
import type { RpcUserOperation, UserOperation } from "viem/account-abstraction"

import * as DevBundler from "./effect/DevBundler.ts"
import { type FacadeState, run, settle, stop } from "./promise/internal/runtime.ts"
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
  readonly setBundling: (mode: DevBundler.Bundling, options?: CallOptions) => Promise<void>
  /** The queued ops in arrival order, for one EntryPoint or all. */
  readonly dumpMempool: (entryPoint?: Address, options?: CallOptions) => Promise<ReadonlyArray<RpcUserOperation>>
  /**
   * Full ERC-7562 validation of an operation without admitting it; an EntryPoint refusal rejects, broken rules are
   * the report's `violations` (see `DevBundler.validate`).
   */
  readonly validate: (
    userOperation: UserOperation,
    options: { readonly entryPoint: Address } & CallOptions
  ) => Promise<DevBundler.ValidationReport>
  /** ERC-7562 reputation, per EntryPoint (tracked in `full` mode). */
  readonly reputation: {
    readonly dump: (entryPoint: Address, options?: CallOptions) => Promise<ReadonlyArray<DevBundler.ReputationEntry>>
    readonly set: (
      entries: ReadonlyArray<Pick<DevBundler.ReputationEntry, "address" | "opsSeen" | "opsIncluded">>,
      entryPoint: Address,
      options?: CallOptions
    ) => Promise<void>
    readonly clear: (options?: CallOptions) => Promise<void>
  }
  /** Empties the mempool and forgets every op's status; reputation stays. */
  readonly clear: (options?: CallOptions) => Promise<void>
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
  const runtime = ManagedRuntime.make(Layer.empty)
  const scope = await runtime.runPromise(Scope.make())
  const started = await runtime.runPromiseExit(
    DevBundler.make({ ...rest, rpc: { url: typeof rpc === "string" ? rpc : rpc.rpcUrl } }).pipe(Scope.provide(scope)),
    { signal }
  )
  if (Exit.isFailure(started)) {
    await runtime.runPromise(Scope.close(scope, Exit.void))
    await runtime.dispose()
    // A failed exit always throws.
    return settle(started as Exit.Exit<never, unknown>, {
      id: "dev bundler",
      method: "createDevBundler",
      signal,
      stopped: false
    })
  }
  const bundler = started.value
  const state: FacadeState = {
    id: "dev bundler",
    // The facade helpers take any runtime; this one provides nothing and never fails to build.
    runtime: runtime as unknown as FacadeState["runtime"],
    closed: Deferred.makeUnsafe<void>(),
    scope,
    transports: [],
    stopping: new AbortController(),
    onStopped: [],
    phase: "running",
    stopPromise: undefined
  }
  return {
    url: bundler.url,
    chainId: bundler.chainId,
    entryPoints: bundler.entryPoints,
    transport: bundler.transport,
    request: (request, call) => run(state, request.method, bundler.request(request), call),
    flush: (call) => run(state, "flush", bundler.flush, call),
    setBundling: (mode, call) => run(state, "setBundling", bundler.setBundling(mode), call),
    dumpMempool: (entryPoint, call) => run(state, "dumpMempool", bundler.dumpMempool(entryPoint), call),
    validate: (userOperation, call) => run(state, "validate", bundler.validate(userOperation, call), call),
    reputation: {
      dump: (entryPoint, call) => run(state, "reputation.dump", bundler.reputation.dump(entryPoint), call),
      set: (entries, entryPoint, call) =>
        run(state, "reputation.set", bundler.reputation.set(entries, entryPoint), call),
      clear: (call) => run(state, "reputation.clear", bundler.reputation.clear, call)
    },
    clear: (call) => run(state, "clear", bundler.clear, call),
    stop: () => stop(state),
    [Symbol.asyncDispose]: () => stop(state)
  }
}
