# devnet/effect/Stack

Several containers as one: services on a network of their own, reaching each other by name, started in
dependency order and stopped in reverse.

A `Stack` is data. `run` creates the network, starts each wave of services once the services it depends on are
started, healthy or completed, and tears everything down when the scope closes. `module` enables a stack in a
devnet: its services start with the chains, can read the chains' URLs, and show up on each chain's handle.

```ts
import { Stack } from "devnet/effect"
```

Since 0.0.1. Stability: experimental.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Guards](#guards) · [Models](#models) · [Modules](#modules) · [Running](#running) · [Utility types](#utility-types)

## Constructors

### make

Since 0.0.1. Stability: experimental.

Declares a stack. Nothing runs until `run`.

```ts
declare function make<
  const Id extends string,
  const Services extends Readonly<Record<string, Container.Container<any>>>
>(
  identifier: Id,
  options: {
    readonly services: Services
    readonly dependsOn?: DependsOn<Services> | undefined
    readonly env?: Env<Services> | undefined
  }
): Stack<Id, Services>
```

**Example** (An app and its database)

```ts
import { Container, Stack } from "devnet/effect"

const db = Container.postgres()
const stack = Stack.make("shop", {
  services: {
    db,
    app: Container.make({ name: "app", image: "ghcr.io/acme/app:1", ports: { http: 8080 } })
  },
  dependsOn: { app: { db: "healthy" } },
  env: ({ services }) => ({
    app: { DATABASE_URL: `postgres://postgres:${db.password}@${services.db.alias}:5432/devnet` }
  })
})
```

## Guards

### isStack

Since 0.0.1. Stability: experimental.

Checks whether a value is a `Stack`.

```ts
declare function isStack(u: unknown): u is Any
```

## Models

### Any

Since 0.0.1. Stability: experimental.

Any stack.

```ts
type Any = Stack<string, any>
```

### Condition

Since 0.0.1. Stability: experimental.

What a service waits for in a service it depends on: `started` (its own readiness passed), `healthy` (its health
check passes) or `completed` (a one-shot job exited with code 0).

```ts
type Condition = "started" | "healthy" | "completed"
```

### Contribution

Since 0.0.1. Stability: experimental.

The module contribution of a stack.

```ts
interface Contribution<S extends Any> extends Module.Contribution {
  readonly effect: { readonly [K in S["identifier"]]: Field<S> }
  readonly promise: { readonly [K in S["identifier"]]: Field<S> }
}
```

### DependsOn

Since 0.0.1. Stability: experimental.

The services each service waits for, never itself.

```ts
type DependsOn<Services> = {
  readonly [K in keyof Services]?: { readonly [D in Exclude<keyof Services, K>]?: Condition }
}
```

### Env

Since 0.0.1. Stability: experimental.

Builds extra environment variables per service.

```ts
type Env<Services> = (
  context: EnvContext<Services>
) => { readonly [K in keyof Services]?: Readonly<Record<string, string>> }
```

### EnvContext

Since 0.0.1. Stability: experimental.

What `env` builds a stack's environment from: each service's alias and internal URLs, and, in a devnet, the chains
as containers reach them.

```ts
interface EnvContext<Services> {
  readonly services: {
    readonly [K in keyof Services]: {
      readonly alias: K & string
      readonly ports: Readonly<Record<PortsOf<Services[K]>, string>>
    }
  }
  readonly chains: Readonly<Record<string, { readonly rpcUrl: string; readonly chainId: number }>>
}
```

### Field

Since 0.0.1. Stability: experimental.

What a stack adds to each chain of the devnet it is enabled in, under the stack's identifier.

```ts
interface Field<S extends Any> {
  readonly services: {
    readonly [K in keyof S["services"]]: { readonly ports: Readonly<Record<PortsOf<S["services"][K]>, string>> }
  }
}
```

### Handle

Since 0.0.1. Stability: experimental.

A running stack, valid until the scope that ran it closes.

```ts
interface Handle<S extends Any> {
  readonly network: string
  readonly services: {
    readonly [K in keyof S["services"]]: Container.Handle<PortsOf<S["services"][K]>>
  }
  readonly logs: Stream.Stream<Logs.LogLine>
}
```

**Members**

- `network`: The network its services share.
- `logs`: Every service's output lines, merged.

### Stack

Since 0.0.1. Stability: experimental.

A stack declaration: data, started by `run`.

```ts
interface Stack<Id extends string, Services extends Readonly<Record<string, Container.Container<any>>>>
  extends Pipeable.Pipeable
{
  readonly [TypeId]: typeof TypeId
  readonly identifier: Id
  readonly services: Services
  readonly dependsOn: DependsOn<Services>
  readonly env: Env<Services> | undefined
}
```

## Modules

### module

Since 0.0.1. Stability: experimental.

Enables a stack in a devnet: it starts with the chains and stops with them, and each of its chains' handles gets
`<identifier>.services.<service>.ports.<port>` URLs.

**Details**

`env` receives the chains' URLs as containers reach them. A Postgres service from `Container.postgres` is
restored with the chains: its database is copied into a template database on snapshot. Workers that attach to the
devnet read the URLs from its manifest and need no Docker access.

```ts
declare function module<S extends Any>(
  self: S
): <const Chains extends string, const O extends {}>(
  options: O & { readonly chains: readonly Chains[] }
) => Module.Module<string, Contribution<S>, Chains, O, never, Docker.Docker>
```

**Example** (A stack next to a chain)

```ts
import { Chain, Devnet, Stack } from "devnet/effect"

declare const stack: Stack.Any

class Local
  extends Devnet.make("local").add({ l1: Chain.ethereum() }).enable(Stack.module(stack)({ chains: ["l1"] }))
{}
```

## Running

### run

Since 0.0.1. Stability: experimental.

Runs a stack in the current scope: its network, then its services wave by wave.

**Details**

- A dependency cycle fails with `Unsupported` naming the services in it.
- Each service joins the stack's network with its key as alias, so `http://db:5432` reaches the `db` service.
- A service another one waits on `healthy` must pass its health check; one waited on `completed` must exit 0.
- Closing the scope stops the services in reverse order, then removes the network.

```ts
declare function run(): <S extends Any>(
  self: S
) => Effect.Effect<Handle<S>, DevnetError.DevnetError, Docker.Docker | Scope.Scope>
declare function run<S extends Any>(
  self: S
): Effect.Effect<Handle<S>, DevnetError.DevnetError, Docker.Docker | Scope.Scope>
```

**Example** (A stack for one test)

```ts
import { Stack } from "devnet/effect"
import { Effect } from "effect"

declare const stack: Stack.Any

const program = Effect.scoped(Effect.gen(function*() {
  const handle = yield* Stack.run(stack)
  return handle.network
}))
```

## Utility types

### PortsOf

Since 0.0.1. Stability: experimental.

The port names of a container declaration.

```ts
type PortsOf<C> = C extends Container.Container<infer P> ? P : never
```
