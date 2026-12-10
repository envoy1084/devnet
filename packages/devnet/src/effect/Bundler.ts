/**
 * The bundler behind the `aa` module, as a declaration (`Bundler.dev(options)`) and the contract its backends
 * implement: the in-process dev bundler is built in; Alto and Rundler register their own backends.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type * as HttpRouter from "effect/http/HttpRouter"
import type * as Layer from "effect/Layer"
import * as Predicate from "effect/Predicate"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import type { Address, Transport } from "viem"

import type * as Alto from "./Alto.ts"
import type * as Chain from "./Chain.ts"
import * as DevBundler from "./DevBundler.ts"
import * as DevnetError from "./DevnetError.ts"
import type * as Isolation from "./Isolation.ts"
import type * as Logs from "./Logs.ts"
import type * as Rundler from "./Rundler.ts"

const TypeId = "~devnet/effect/Bundler"

/**
 * A bundler implementation.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Kind = "dev" | "alto" | "rundler"

/**
 * Which bundler `aa` starts on each of its chains, with that bundler's options. Plain data: it is part of the
 * module's options.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Declaration {
  readonly [TypeId]: typeof TypeId
  readonly kind: Kind
  readonly options: unknown
}

/**
 * Checks whether a value is a bundler declaration.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isDeclaration = (u: unknown): u is Declaration => Predicate.hasProperty(u, TypeId)

/**
 * The options of the dev bundler under `aa`: those of `DevBundler.make`, without what `aa` decides (the chain, the
 * EntryPoints and the HTTP server, which `aa` shares with the paymaster).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type DevOptions = Omit<DevBundler.Options, "rpc" | "entryPoints" | "http">

/**
 * The in-process dev bundler, with its options.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const dev = (options: DevOptions = {}): Declaration => ({ [TypeId]: TypeId, kind: "dev", options })

/**
 * Pimlico's Alto (the user's `@pimlico/alto` 0.0.21, patched for anvil as it loads), with its options. Its
 * implementation loads when an Alto bundler first starts.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const alto = (options: Alto.Options = {}): Declaration => ({ [TypeId]: TypeId, kind: "alto", options })

/**
 * Alchemy's Rundler 0.11 (the sha256-pinned release binary, downloaded on first use), with its options. Its
 * implementation loads when a Rundler bundler first starts.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const rundler = (options: Rundler.Options = {}): Declaration => ({
  [TypeId]: TypeId,
  kind: "rundler",
  options
})

/**
 * What a backend gets to start a bundler on one chain.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface BackendInput {
  readonly chain: Chain.Handle<string, any>
  readonly entryPoints: ReadonlyArray<{ readonly version: DevBundler.EntryPointVersion; readonly address: Address }>
  readonly options: unknown
}

/**
 * A bundler a backend started: its viem transport, the EntryPoints it serves, and how to make queued operations land
 * (`flush`) and catch up after the chain reverted (`resync`). An in-process bundler gives `routes` to serve on the
 * chain's server; one with its own server gives its `url`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Started {
  readonly transport: Transport
  readonly entryPoints: ReadonlyArray<{ readonly version: DevBundler.EntryPointVersion; readonly address: Address }>
  readonly flush: Effect.Effect<void, DevnetError.DevnetError>
  readonly resync: Effect.Effect<void, DevnetError.DevnetError>
  readonly routes?: ((path: string) => Layer.Layer<never, never, HttpRouter.HttpRouter>) | undefined
  readonly url?: string | undefined
  readonly participant?: Isolation.Participant | undefined
  /** The lines of the processes it runs, merged into the devnet's logs. */
  readonly logs?: Stream.Stream<Logs.LogLine> | undefined
}

/**
 * What a bundler implementation provides.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Backend {
  readonly kind: Kind
  readonly start: (input: BackendInput) => Effect.Effect<Started, DevnetError.DevnetError, Scope.Scope>
}

const devBackend: Backend = {
  kind: "dev",
  start: (input) =>
    Effect.map(
      DevBundler.make({
        ...(input.options as DevOptions),
        rpc: input.chain,
        entryPoints: input.entryPoints.map((entryPoint) => entryPoint.version),
        http: false
      }),
      (bundler): Started => ({
        transport: bundler.transport,
        entryPoints: bundler.entryPoints,
        flush: Effect.asVoid(bundler.flush),
        // Its participant restores the mempool with the chain, so there is nothing to catch up on.
        resync: Effect.void,
        routes: (path) => DevBundler.routes(bundler, { path }),
        participant: bundler.participant
      })
    )
}

const backends = new Map<Kind, Backend>([["dev", devBackend]])

/**
 * Registers a backend for its kind, replacing any before it.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const register = (backend: Backend): Backend => {
  backends.set(backend.kind, backend)
  return backend
}

/**
 * The backend registered for a declaration's kind; `Unsupported` when none is.
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const backendOf = (declaration: Declaration): Effect.Effect<Backend, DevnetError.DevnetError> => {
  const backend = backends.get(declaration.kind)
  // Loaded on first use, so devnets without Alto or Rundler never load their implementations.
  if (backend === undefined && declaration.kind === "alto") {
    return Effect.map(
      Effect.promise(() => import("./internal/alto/backend.ts")),
      (implementation) => register({ kind: "alto", start: implementation.start })
    )
  }
  if (backend === undefined && declaration.kind === "rundler") {
    return Effect.map(
      Effect.promise(() => import("./internal/rundler/backend.ts")),
      (implementation) => register({ kind: "rundler", start: implementation.start })
    )
  }
  return backend === undefined
    ? Effect.fail(
      new DevnetError.DevnetError({
        module: "Bundler",
        method: "start",
        reason: new DevnetError.Unsupported({
          capability: `bundler:${declaration.kind}`,
          engine: "no backend is registered for it"
        })
      })
    )
    : Effect.succeed(backend)
}
