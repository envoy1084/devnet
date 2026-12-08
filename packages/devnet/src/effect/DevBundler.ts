/**
 * The dev bundler: an ERC-4337 bundler for tests, in the same process as the devnet.
 *
 * It keeps no copy of the chain (receipts, nonces and lookups are read from the node on every request), has no clock
 * of its own (time checks use the chain's pending block), never polls and never retries. Its only state, the
 * mempool, is an isolation participant, so a revert restores it with the chains. It serves EntryPoints v0.6–v0.9,
 * estimates gas, validates with the EntryPoint (`entrypoint`) or not at all (`off`), and bundles each operation at
 * once (`immediate`, the default), as they arrive (`auto`) or on `flush` (`manual`).
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import * as Http from "node:http"
import { type Address, type Client, createClient, custom, type Hash, type Hex, http, type Transport } from "viem"
import type { RpcUserOperation } from "viem/account-abstraction"

import type * as Chain from "./Chain.ts"
import * as DevnetError from "./DevnetError.ts"
import { engineConfig } from "./internal/bundler/config.ts"
import * as Engine from "./internal/bundler/engine.ts"
import { type BundlerRpcError, toDevnetError } from "./internal/bundler/errors.ts"
import { answer, toJson } from "./internal/bundler/rpc.ts"
import type * as Isolation from "./Isolation.ts"

/**
 * An EntryPoint version.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type EntryPointVersion = "0.6" | "0.7" | "0.8" | "0.9"

/**
 * When the bundler bundles: each operation at once (`immediate`), as they arrive (`auto`), or on `flush` (`manual`).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Bundling = "immediate" | "auto" | "manual"

/**
 * How much the bundler validates: with the EntryPoint (`entrypoint`), not at all (`off`), or ERC-7562's rules
 * (`full`, not supported yet).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Validation = "entrypoint" | "off" | "full"

/**
 * The options of a dev bundler.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Options {
  /** The chain: a devnet chain's handle, or any anvil's URL. */
  readonly rpc: Chain.Handle<string, any> | { readonly url: string }
  /** The EntryPoints to serve; `"detect"` (the default) serves every version with code on the chain. */
  readonly entryPoints?: ReadonlyArray<EntryPointVersion> | "detect" | undefined
  readonly bundling?: Bundling | undefined
  readonly validation?: Validation | undefined
  /** Executors per EntryPoint version (1 by default): bundles of one version are sent by one executor at a time. */
  readonly executors?: number | undefined
  /** At most this many ops per bundle in `auto` and `manual` modes (16 by default). */
  readonly maxBundleSize?: number | undefined
  readonly mempool?: {
    /** Queued ops per sender (4 by default, ERC-7562's limit for an unstaked sender). */
    readonly maxPerSender?: number | undefined
    /** How much a replacement must raise both fees, in percent (10 by default). */
    readonly replacementBumpPercent?: number | undefined
  } | undefined
  readonly gas?: {
    /** Added to measured gas limits: 0.1 (10 %) by default. */
    readonly margin?: number | undefined
    /** The binary search's bound (20 by default). */
    readonly maxIterations?: number | undefined
  } | undefined
  /** The priority fee `pimlico_getUserOperationGasPrice` suggests (1,000,000 wei by default). */
  readonly fees?: { readonly priorityFee?: bigint | undefined } | undefined
  /**
   * The HTTP server: `127.0.0.1` on a free port by default (its address is `url`); `false` serves no HTTP, only the
   * in-process `transport`.
   */
  readonly http?: false | { readonly port?: number | undefined; readonly host?: string | undefined } | undefined
}

/**
 * A running dev bundler.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Service {
  /** The HTTP JSON-RPC endpoint (`POST /`, and `GET /health`); `undefined` with `http: false`. */
  readonly url: string | undefined
  readonly chainId: number
  readonly entryPoints: ReadonlyArray<{ readonly version: EntryPointVersion; readonly address: Address }>
  /** A JSON-RPC request, in process; bundler errors are `UserOperationFailed` with the ERC-7769 code. */
  readonly request: (
    request: { readonly method: string; readonly params?: ReadonlyArray<unknown> | undefined }
  ) => Effect.Effect<unknown, DevnetError.DevnetError>
  /** A JSON-RPC body (one request or a batch) answered as JSON-RPC: what an HTTP server serves. */
  readonly answer: (body: unknown) => Effect.Effect<unknown>
  /** A viem transport over `request`: no HTTP hop, no retries. */
  readonly transport: Transport
  /** Bundles every eligible queued op now; the bundle transaction hashes (none when nothing was eligible). */
  readonly flush: Effect.Effect<ReadonlyArray<Hash>, DevnetError.DevnetError>
  readonly setBundling: (mode: Bundling) => Effect.Effect<void>
  /** The queued ops in arrival order, in RPC form, for one EntryPoint or all. */
  readonly dumpMempool: (
    entryPoint?: Address | undefined
  ) => Effect.Effect<ReadonlyArray<RpcUserOperation>, DevnetError.DevnetError>
  /** Empties the mempool and forgets every op's status. */
  readonly clear: Effect.Effect<void>
  /** Snapshots and restores the mempool with the chains; register it with the devnet's isolation registry. */
  readonly participant: Isolation.Participant
}

/**
 * The dev bundler service.
 *
 * @stability unstable
 * @category services
 * @since 0.0.1
 */
export class DevBundler extends Context.Service<DevBundler, Service>()("devnet/effect/DevBundler") {}

/**
 * Starts a dev bundler on a chain.
 *
 * **Details**
 *
 * Executors (keys derived per EntryPoint version) are funded without transactions when it starts and topped up before
 * each bundle. Bundles are sent synchronously, so an `eth_sendUserOperation` in `immediate` mode returns once its
 * receipt exists. The bundler stops with the scope.
 *
 * **Example** (A dev bundler for a devnet chain)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { createBundlerClient } from "viem/account-abstraction"
 * import { DevBundler, Devnet } from "devnet/effect"
 *
 * const program = Effect.gen(function*() {
 *   const l1 = yield* Devnet.chain(Local, "l1")
 *   const bundler = yield* DevBundler.make({ rpc: l1 })
 *   const client = createBundlerClient({ client: l1.client, transport: bundler.transport })
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const make: (options: Options) => Effect.Effect<Service, DevnetError.DevnetError, Scope.Scope> = Effect.fn(
  "DevBundler.make"
)(function*(options) {
  const client: Client = "url" in options.rpc
    ? createClient({ transport: http(options.rpc.url, { retryCount: 0 }) })
    : options.rpc.client
  const config = yield* engineConfig(client, options).pipe(Effect.mapError((error) => toDevnetError(error, "make")))
  if (config.bundling === "immediate" && !config.mines) {
    return yield* new DevnetError.DevnetError({
      module: "DevBundler",
      method: "make",
      reason: new DevnetError.Unsupported({
        capability: "immediate bundling on a chain that does not mine (manual mining)",
        engine: "dev bundler; use bundling \"manual\" and mine yourself"
      })
    })
  }
  const engine = yield* Engine.make(config).pipe(Effect.mapError((error) => toDevnetError(error, "make")))
  const request = (call: { readonly method: string; readonly params?: ReadonlyArray<unknown> | undefined }) =>
    engine.handle(call.method, call.params ?? []).pipe(
      Effect.map(toJson),
      Effect.mapError((error: BundlerRpcError) => toDevnetError(error, call.method))
    )
  const transport = custom({
    request: ({ method, params }) =>
      Effect.runPromise(answer(engine.handle, { jsonrpc: "2.0", id: 0, method, params })).then((response) => {
        const { error, result } = response as {
          readonly result?: unknown
          readonly error?: { readonly code: number; readonly message: string; readonly data?: Hex }
        }
        if (error !== undefined) throw Object.assign(new Error(error.message), error)
        return result
      })
  }, { retryCount: 0 })
  const respond = (body: unknown) => answer(engine.handle, body)
  const listen = options.http === false
    ? undefined
    : { port: options.http?.port ?? 0, host: options.http?.host ?? "127.0.0.1" }
  const url = listen === undefined ? undefined : yield* serve(respond, listen).pipe(
    Effect.mapError((cause) =>
      new DevnetError.DevnetError({
        module: "DevBundler",
        method: "make",
        reason: new DevnetError.PortUnavailable({ ...listen, cause })
      })
    )
  )
  return {
    url,
    chainId: config.chainId,
    entryPoints: config.entryPoints.map((entryPoint) => ({ version: entryPoint.version, address: entryPoint.address })),
    request,
    answer: respond,
    transport,
    flush: engine.flush.pipe(Effect.mapError((error) => toDevnetError(error, "flush"))),
    setBundling: engine.setBundling,
    dumpMempool: (entryPoint) =>
      engine.dumpMempool(entryPoint).pipe(
        Effect.map((ops) => ops as ReadonlyArray<RpcUserOperation>),
        Effect.mapError((error) => toDevnetError(error, "dumpMempool"))
      ),
    clear: engine.clear,
    participant: engine.participant
  } satisfies Service
})

/**
 * A layer of the dev bundler service.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layer = (options: Options): Layer.Layer<DevBundler, DevnetError.DevnetError> =>
  Layer.effect(DevBundler, make(options))

// JSON-RPC over HTTP: POST a request or a batch; GET answers 200 for health checks.
const httpApp = Effect.fnUntraced(function*(respond: (body: unknown) => Effect.Effect<unknown>) {
  const request = yield* HttpServerRequest.HttpServerRequest
  if (request.method === "GET") return HttpServerResponse.text("ok")
  const body = yield* request.json.pipe(Effect.option)
  if (body._tag === "None") {
    return HttpServerResponse.jsonUnsafe({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } })
  }
  return HttpServerResponse.jsonUnsafe(yield* respond(body.value))
})

const serve = Effect.fnUntraced(function*(
  respond: (body: unknown) => Effect.Effect<unknown>,
  listen: { readonly port: number; readonly host: string }
) {
  const server = yield* NodeHttpServer.make(() => Http.createServer(), { port: listen.port, host: listen.host })
  yield* server.serve(httpApp(respond))
  const address = server.address as { readonly port: number }
  return `http://${listen.host}:${address.port}`
})

/**
 * The bundler's JSON-RPC routes for an `HttpRouter`: `POST <path>` and `GET <path>/health`, to serve it next to other
 * routes on one server.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const routes = (
  bundler: Service,
  options?: { readonly path?: string | undefined }
): Layer.Layer<never, never, HttpRouter.HttpRouter> => {
  const path = (options?.path ?? "/") as HttpRouter.PathInput
  const health = `${path === "/" ? "" : path}/health` as HttpRouter.PathInput
  return Layer.mergeAll(
    HttpRouter.add("POST", path, httpApp(bundler.answer)),
    HttpRouter.add("GET", health, HttpServerResponse.text("ok"))
  )
}
