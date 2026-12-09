/**
 * Several containers as one: services on a network of their own, reaching each other by name, started in
 * dependency order and stopped in reverse.
 *
 * A `Stack` is data. `run` creates the network, starts each wave of services once the services it depends on are
 * started, healthy or completed, and tears everything down when the scope closes. `module` enables a stack in a
 * devnet: its services start with the chains, can read the chains' URLs, and show up on each chain's handle.
 *
 * @stability experimental
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import { dual } from "effect/Function"
import * as Option from "effect/Option"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"

import * as Container from "./Container.ts"
import * as DevnetError from "./DevnetError.ts"
import * as Docker from "./Docker.ts"
import { runContainer } from "./internal/docker/run.ts"
import { postgresDatabases, postgresParticipant } from "./internal/docker/services.ts"
import type * as Logs from "./Logs.ts"
import * as Module from "./Module.ts"

const TypeId = "~devnet/effect/Stack"

/**
 * The port names of a container declaration.
 *
 * @stability experimental
 * @category utility types
 * @since 0.0.1
 */
export type PortsOf<C> = C extends Container.Container<infer P> ? P : never

/**
 * What a service waits for in a service it depends on: `started` (its own readiness passed), `healthy` (its health
 * check passes) or `completed` (a one-shot job exited with code 0).
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export type Condition = "started" | "healthy" | "completed"

/**
 * The services each service waits for, never itself.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export type DependsOn<Services> = {
  readonly [K in keyof Services]?: { readonly [D in Exclude<keyof Services, K>]?: Condition }
}

/**
 * What `env` builds a stack's environment from: each service's alias and internal URLs, and, in a devnet, the chains
 * as containers reach them.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface EnvContext<Services> {
  readonly services: {
    readonly [K in keyof Services]: {
      readonly alias: K & string
      readonly ports: Readonly<Record<PortsOf<Services[K]>, string>>
    }
  }
  readonly chains: Readonly<Record<string, { readonly rpcUrl: string; readonly chainId: number }>>
}

/**
 * Builds extra environment variables per service.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export type Env<Services> = (
  context: EnvContext<Services>
) => { readonly [K in keyof Services]?: Readonly<Record<string, string>> }

/**
 * A stack declaration: data, started by `run`.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Stack<Id extends string, Services extends Readonly<Record<string, Container.Container<any>>>>
  extends Pipeable.Pipeable
{
  readonly [TypeId]: typeof TypeId
  readonly identifier: Id
  readonly services: Services
  readonly dependsOn: DependsOn<Services>
  readonly env: Env<Services> | undefined
}

/**
 * Any stack.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
// `any` services: a stack's `env` reads its own services, so a stack is not assignable to one over all records.
export type Any = Stack<string, any>

/**
 * A running stack, valid until the scope that ran it closes.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Handle<S extends Any> {
  /** The network its services share. */
  readonly network: string
  readonly services: {
    readonly [K in keyof S["services"]]: Container.Handle<PortsOf<S["services"][K]>>
  }
  /** Every service's output lines, merged. */
  readonly logs: Stream.Stream<Logs.LogLine>
}

/**
 * Checks whether a value is a `Stack`.
 *
 * @stability experimental
 * @category guards
 * @since 0.0.1
 */
export const isStack = (u: unknown): u is Any => Predicate.hasProperty(u, TypeId)

const Proto = { ...Pipeable.Prototype, [TypeId]: TypeId }

/**
 * Declares a stack. Nothing runs until `run`.
 *
 * **Example** (An app and its database)
 *
 * ```ts
 * import { Container, Stack } from "devnet/effect"
 *
 * const db = Container.postgres()
 * const stack = Stack.make("shop", {
 *   services: {
 *     db,
 *     app: Container.make({ name: "app", image: "ghcr.io/acme/app:1", ports: { http: 8080 } })
 *   },
 *   dependsOn: { app: { db: "healthy" } },
 *   env: ({ services }) => ({
 *     app: { DATABASE_URL: `postgres://postgres:${db.password}@${services.db.alias}:5432/devnet` }
 *   })
 * })
 * ```
 *
 * @stability experimental
 * @category constructors
 * @since 0.0.1
 */
export const make = <
  const Id extends string,
  const Services extends Readonly<Record<string, Container.Container<any>>>
>(identifier: Id, options: {
  readonly services: Services
  readonly dependsOn?: DependsOn<Services> | undefined
  readonly env?: Env<Services> | undefined
}): Stack<Id, Services> =>
  Object.assign(Object.create(Proto), {
    identifier,
    services: options.services,
    dependsOn: options.dependsOn ?? {},
    env: options.env
  })

const cycle = (self: Any, names: ReadonlyArray<string>) =>
  new DevnetError.DevnetError({
    module: "Stack",
    method: "run",
    reason: new DevnetError.Unsupported({
      capability: `a dependency cycle among ${names.join(", ")}`,
      engine: `stack ${self.identifier}`
    })
  })

// Each wave holds the services whose dependencies are all in earlier waves.
const waves = (self: Any): Effect.Effect<ReadonlyArray<ReadonlyArray<string>>, DevnetError.DevnetError> => {
  const dependencies = (name: string) => Object.keys((self.dependsOn as Record<string, object>)[name] ?? {})
  let left = Object.keys(self.services)
  const done = new Set<string>()
  const result: Array<ReadonlyArray<string>> = []
  while (left.length > 0) {
    const wave = left.filter((name) => dependencies(name).every((dependency) => done.has(dependency)))
    if (wave.length === 0) return Effect.fail(cycle(self, left))
    for (const name of wave) done.add(name)
    left = left.filter((name) => !done.has(name))
    result.push(wave)
  }
  return Effect.succeed(result)
}

// The strongest condition any dependent asks of a service decides how it is started.
const readinessFor = (self: Any, name: string): Container.Readiness<string> | undefined => {
  const asked = Object.values(self.dependsOn as Record<string, Record<string, Condition>>)
    .map((conditions) => conditions[name])
  const service = self.services[name]!
  if (asked.includes("completed")) return Container.completed
  if (asked.includes("healthy")) {
    return service.readiness === undefined ? Container.healthy : Container.all(service.readiness, Container.healthy)
  }
  return service.readiness
}

const runImpl = Effect.fnUntraced(function*<S extends Any>(
  self: S,
  options?: { readonly chains?: EnvContext<unknown>["chains"] | undefined }
) {
  const docker = yield* Docker.Docker
  const order = yield* waves(self)
  const session = docker.labels(self.identifier)["devnet.session"]!.slice(0, 8)
  const network = `devnet-${session}-${self.identifier}-${Math.random().toString(36).slice(2, 6)}`
  // Created first, so it is removed after every service.
  yield* Effect.acquireRelease(
    docker.createNetwork(network, docker.labels(self.identifier)),
    () =>
      docker.removeNetwork(network).pipe(
        Effect.catchCause((cause) => Effect.logWarning(`devnet: could not remove network ${network}`, cause))
      )
  )

  const services = Object.fromEntries(
    Object.entries(self.services as Record<string, Container.Container<string>>).map(([name, service]) => [name, {
      alias: name,
      ports: Object.fromEntries(
        Object.entries(service.ports).map(([port, number]) => [port, `http://${name}:${number}`])
      )
    }])
  )
  const env = (self.env?.({ services, chains: options?.chains ?? {} } as never) ?? {}) as Record<
    string,
    Readonly<Record<string, string>> | undefined
  >

  const handles: Record<string, Container.Handle<string>> = {}
  for (const wave of order) {
    yield* Effect.forEach(wave, (name) =>
      Effect.map(
        runContainer(self.services[name]!, {
          network: { name: network, alias: name },
          env: env[name],
          readiness: readinessFor(self, name)
        }),
        (handle) => void (handles[name] = handle)
      ), { concurrency: "unbounded", discard: true })
  }
  return {
    network,
    services: handles,
    logs: Stream.mergeAll(Object.values(handles).map((handle) => handle.logs.lines), { concurrency: "unbounded" })
  } as unknown as Handle<S>
})

/**
 * Runs a stack in the current scope: its network, then its services wave by wave.
 *
 * **Details**
 *
 * - A dependency cycle fails with `Unsupported` naming the services in it.
 * - Each service joins the stack's network with its key as alias, so `http://db:5432` reaches the `db` service.
 * - A service another one waits on `healthy` must pass its health check; one waited on `completed` must exit 0.
 * - Closing the scope stops the services in reverse order, then removes the network.
 *
 * **Example** (A stack for one test)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Stack } from "devnet/effect"
 *
 * declare const stack: Stack.Any
 *
 * const program = Effect.scoped(Effect.gen(function*() {
 *   const handle = yield* Stack.run(stack)
 *   return handle.network
 * }))
 * ```
 *
 * @stability experimental
 * @category running
 * @since 0.0.1
 */
export const run: {
  (): <S extends Any>(self: S) => Effect.Effect<Handle<S>, DevnetError.DevnetError, Docker.Docker | Scope.Scope>
  <S extends Any>(self: S): Effect.Effect<Handle<S>, DevnetError.DevnetError, Docker.Docker | Scope.Scope>
} = dual((args) => isStack(args[0]), (self: Any) => runImpl(self))

/**
 * What a stack adds to each chain of the devnet it is enabled in, under the stack's identifier.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Field<S extends Any> {
  readonly services: {
    readonly [K in keyof S["services"]]: { readonly ports: Readonly<Record<PortsOf<S["services"][K]>, string>> }
  }
}

/**
 * The module contribution of a stack.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Contribution<S extends Any> extends Module.Contribution {
  readonly effect: { readonly [K in S["identifier"]]: Field<S> }
  readonly promise: { readonly [K in S["identifier"]]: Field<S> }
}

/**
 * Enables a stack in a devnet: it starts with the chains and stops with them, and each of its chains' handles gets
 * `<identifier>.services.<service>.ports.<port>` URLs.
 *
 * **Details**
 *
 * `env` receives the chains' URLs as containers reach them. A Postgres service from `Container.postgres` is
 * restored with the chains: its database is copied into a template database on snapshot. Workers that attach to the
 * devnet read the URLs from its manifest and need no Docker access.
 *
 * **Example** (A stack next to a chain)
 *
 * ```ts
 * import { Chain, Devnet, Stack } from "devnet/effect"
 *
 * declare const stack: Stack.Any
 *
 * class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }).enable(Stack.module(stack)({ chains: ["l1"] })) {}
 * ```
 *
 * @stability experimental
 * @category modules
 * @since 0.0.1
 */
export const module = <S extends Any>(self: S) =>
  Module.define<Contribution<S>>()({
    name: self.identifier,
    identifier: `stack/${self.identifier}`,
    start: Effect.fnUntraced(function*(context: Module.StartContext) {
      // Optional in the types, so a devnet with a stack needs no Docker service where it is only declared.
      const found = yield* Effect.serviceOption(Docker.Docker)
      if (Option.isNone(found)) {
        return yield* new DevnetError.DevnetError({
          module: "Stack",
          method: "module",
          reason: new DevnetError.Unsupported({
            capability: `stack ${self.identifier}`,
            engine: "a devnet without the Docker service; provide Docker.layer()"
          })
        })
      }
      const docker = found.value
      const chains: Record<string, { readonly rpcUrl: string; readonly chainId: number }> = {}
      for (const name of context.chains) {
        const chain = context.chain(name)
        chains[name] = { rpcUrl: yield* Docker.fromContainers(chain.rpcUrl), chainId: chain.chainId }
      }
      const handle = yield* runImpl(self, { chains }).pipe(Effect.provideService(Docker.Docker, docker))
      const field = fieldOf(handle as Handle<Any>)
      const declared = self.services as Record<string, Container.Container<string>>
      const participants = Object.entries(declared).flatMap(([name, service]) => {
        const postgres = postgresDatabases.get(service)
        if (postgres === undefined) return []
        return [postgresParticipant(docker, {
          identifier: `module/${self.identifier}/${name}`,
          chains: context.chains,
          container: (handle as Handle<Any>).services[name]!.id,
          database: postgres.database
        })]
      })
      return {
        chain: () => ({ [self.identifier]: field }),
        promise: () => ({ [self.identifier]: field }),
        participants,
        logs: (handle as Handle<Any>).logs,
        manifest: () => field as unknown as Module.ManifestEntry
      } satisfies Module.Instance
    }),
    attach: (_context, _options, entries) =>
      Effect.succeed({
        chain: (chain: string) => ({ [self.identifier]: entries[chain] }),
        promise: (chain: string) => ({ [self.identifier]: entries[chain] })
      })
  })

const fieldOf = (handle: Handle<Any>): Field<Any> => ({
  services: Object.fromEntries(
    Object.entries(handle.services).map((
      [name, service]
    ) => [name, {
      ports: Object.fromEntries(Object.entries(service.ports).map(([port, published]) => [port, published.url]))
    }])
  )
})
