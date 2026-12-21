/**
 * Process modules: processes that run next to a devnet's chains, such as a bundler, a relayer or an indexer.
 *
 * A module is defined once with `Module.define<Contribution>()({ name, start })` and enabled on chains with its
 * options (`Devnet.make(id).add(chains).enable(indexer({ chains: ["app"], … }))`, or `modules` in `Devnet.define`). It starts after its chains and the modules it depends
 * on, and contributes fields to its chains' handles, services, isolation participants, logs and manifest entries.
 * The `Contribution` type says what the fields are, so `handle.app.indexer` is typed.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Predicate from "effect/Predicate"
import type * as Scope from "effect/Scope"
import type * as Types from "effect/Types"

import * as DevnetError from "./DevnetError.ts"
import type { Capability, FamilyName } from "./internal/chainConfig.ts"
import { listen } from "./internal/httpListen.ts"
import * as ModuleTypes from "./internal/moduleTypes.ts"
import * as Redaction from "./Redaction.ts"

/**
 * A process module enabled on some chains, with its options.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Module<
  out Name extends string = string,
  out C extends Contribution = Contribution,
  out Chains extends string = string,
  out Options = unknown,
  out Caps extends Capability = never,
  out R = never
> {
  readonly _tag: "ProcessModule"
  readonly [ModuleTypes.ProcessModuleTypeId]: {
    readonly _C: Types.Covariant<C>
    readonly _Caps: Types.Covariant<Caps>
    readonly _R: Types.Covariant<R>
  }
  readonly name: Name
  /** Its identity in errors and manifests, such as `"devnet/aa"`. */
  readonly identifier: string
  readonly chains: ReadonlyArray<Chains>
  readonly options: Options
  readonly requires: ReadonlyArray<Caps>
  readonly dependsOn: ReadonlyArray<{ readonly name: string }>
  readonly start: (context: StartContext) => Effect.Effect<Instance, DevnetError.DevnetError, Scope.Scope | R>
  readonly attach:
    | ((
      context: StartContext,
      entries: Readonly<Record<string, ManifestEntry>>
    ) => Effect.Effect<Instance, DevnetError.DevnetError, Scope.Scope>)
    | undefined
}

/**
 * What a module adds to the types of its chains' handles, as a type-level function of the devnet, the chain and the
 * options (`this["Chain"]`, `this["Options"]`): `effect` for the Effect handle, `promise` for the Promise one.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Contribution {
  readonly DevnetId: string
  readonly Chain: string
  readonly Family: FamilyName
  readonly Options: unknown
  readonly promise: unknown
  readonly effect: unknown
  readonly services: unknown
  /** Members it adds to the devnet's Effect handle itself, under a reserved name such as `relayer`. */
  readonly devnetEffect: unknown
  /** Members it adds to the devnet's Promise handle itself. */
  readonly devnetPromise: unknown
}

/**
 * What a started module gives the devnet.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Instance = ModuleTypes.ModuleInstance

/**
 * What a module gets when it starts.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type StartContext = ModuleTypes.ModuleRuntimeContext

/**
 * Runs an effect for a module's Promise field, under the Promise handle's rejection contract.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Runner = ModuleTypes.ModuleRunner

/**
 * What a module records about itself on one chain, for workers that attach.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ManifestEntry = ModuleTypes.ManifestEntry

/**
 * Defines a process module.
 *
 * **Details**
 *
 * `start` runs in a scope that lives as long as the devnet: processes it starts there stop with it. It returns an
 * `Instance`: `chain(name)` gives the fields added to each of its chains' handles. `attach`, when given, builds the
 * same instance in a worker from the manifest entries `manifest` returned, without starting anything; a module
 * without it cannot be attached to.
 *
 * **Example** (A module that adds a field to its chains)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Module } from "devnet/effect"
 *
 * interface Greeter extends Module.Contribution {
 *   readonly effect: { readonly greeting: string }
 *   readonly promise: { readonly greeting: string }
 * }
 *
 * export const greeter = Module.define<Greeter>()({
 *   name: "greeter",
 *   start: (context, options: { readonly word: string }) =>
 *     Effect.succeed({ chain: (chain) => ({ greeting: `${options.word}, ${chain}` }) })
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const define = ModuleTypes.define

/**
 * Checks whether a value is a module (a process module or a setup module).
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isModule = (u: unknown): u is ModuleTypes.AnyModule =>
  Predicate.hasProperty(u, "_tag") && (u._tag === "ProcessModule" || u._tag === "SetupModule")

/**
 * Serves an HTTP app in this process until the scope closes, and returns the base URL it answers on.
 *
 * **When to use**
 *
 * Use to serve, from a module's `start`, a gateway, a mock API or a webhook sink next to the chains: `start`'s scope
 * lives as long as the devnet, so the server stops with it.
 *
 * **Details**
 *
 * It listens on `host` (`127.0.0.1` by default) and `port` (0 by default, a free one). The app reads the request
 * from `HttpServerRequest`; its other requirements become the effect's. With `requestLog: true` the server records
 * the method and path of every request it serves, and answers `GET /.devnet/requests` with them itself:
 * `servedRequests(url)` reads them, from any process that has the URL.
 *
 * **Gotchas**
 *
 * A port already in use fails with `PortUnavailable`. Workers that attach to the devnet do not run `start`: record
 * the URL in the instance's `manifest` and read it back in `attach`. The request log only grows: snapshots and
 * reverts leave it alone, so a test compares counts before and after.
 *
 * **Example** (A module that serves a gateway)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { HttpServerResponse } from "effect/http"
 * import { Module } from "devnet/effect"
 *
 * interface Gateway extends Module.Contribution {
 *   readonly effect: { readonly gateway: { readonly url: string } }
 *   readonly promise: { readonly gateway: { readonly url: string } }
 * }
 *
 * export const gateway = Module.define<Gateway>()({
 *   name: "gateway",
 *   start: () =>
 *     Effect.map(Module.serve(Effect.succeed(HttpServerResponse.text("ok"))), (url) => ({
 *       chain: () => ({ gateway: { url } }),
 *       manifest: () => ({ url })
 *     }))
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const serve = <E, R>(
  app: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
  options?: {
    readonly host?: string | undefined
    readonly port?: number | undefined
    readonly requestLog?: boolean | undefined
  }
): Effect.Effect<string, DevnetError.DevnetError, Exclude<R, HttpServerRequest.HttpServerRequest> | Scope.Scope> => {
  const host = options?.host ?? "127.0.0.1"
  const port = options?.port ?? 0
  return listen(options?.requestLog === true ? logging(app) : app, { host, port }).pipe(
    Effect.mapError((cause) =>
      new DevnetError.DevnetError({
        module: "Module",
        method: "serve",
        reason: new DevnetError.PortUnavailable({ host, port, cause })
      })
    )
  )
}

const requestLogPath = "/.devnet/requests"

const logging = <E, R>(
  app: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>
): Effect.Effect<HttpServerResponse.HttpServerResponse, E, R | HttpServerRequest.HttpServerRequest> => {
  const log: Array<ServedRequest> = []
  return Effect.gen(function*() {
    const request = yield* HttpServerRequest.HttpServerRequest
    if (request.method === "GET" && request.url === requestLogPath) return HttpServerResponse.jsonUnsafe(log)
    log.push({ method: request.method, path: request.url })
    return yield* app
  })
}

/**
 * A request a server started by `serve` with `requestLog` served: its method and its path with the query.
 *
 * @stability unstable
 * @category models
 * @since 0.0.6
 */
export interface ServedRequest {
  readonly method: string
  readonly path: string
}

/**
 * Returns the requests a server started by `serve` with `requestLog: true` served, oldest first.
 *
 * **When to use**
 *
 * Use to assert how often a module's gateway, mock API or webhook sink was called, such as a test that checks a
 * cached lookup did not ask the gateway again. Filter by `path` for one route.
 *
 * **Details**
 *
 * It reads the server's log over HTTP, so a worker that only has the URL (from the module's manifest) reads it too.
 * A server without `requestLog`, or a URL nothing answers on, fails with `TransportFailed`.
 *
 * **Example** (Counting a route's requests)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { HttpServerResponse } from "effect/http"
 * import { Module } from "devnet/effect"
 *
 * const program = Effect.gen(function*() {
 *   const url = yield* Module.serve(Effect.succeed(HttpServerResponse.text("ok")), { requestLog: true })
 *   yield* Effect.promise(() => fetch(`${url}/dns/query`, { method: "POST" }))
 *   const served = yield* Module.servedRequests(url)
 *   return served.filter((request) => request.path.startsWith("/dns/")).length // 1
 * })
 * ```
 *
 * @stability unstable
 * @category getters
 * @since 0.0.6
 */
export const servedRequests = (url: string): Effect.Effect<ReadonlyArray<ServedRequest>, DevnetError.DevnetError> =>
  Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(new URL(requestLogPath, url), { signal })
      if (!response.ok) throw new Error(`${requestLogPath} answered ${response.status}`)
      return (await response.json()) as ReadonlyArray<ServedRequest>
    },
    catch: (cause) =>
      new DevnetError.DevnetError({
        module: "Module",
        method: "servedRequests",
        reason: new DevnetError.TransportFailed({
          host: Redaction.url(url),
          description: `could not read the request log: ${cause instanceof Error ? cause.message : String(cause)}`,
          cause
        })
      })
  })
