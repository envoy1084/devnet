# devnet/effect/Module

Process modules: processes that run next to a devnet's chains, such as a bundler, a relayer or an indexer.

A module is defined once with `Module.define<Contribution>()({ name, start })` and enabled on chains with its
options (`Devnet.make(id).add(chains).enable(indexer({ chains: ["app"], … }))`, or `modules` in `Devnet.define`). It starts after its chains and the modules it depends
on, and contributes fields to its chains' handles, services, isolation participants, logs and manifest entries.
The `Contribution` type says what the fields are, so `handle.app.indexer` is typed.

```ts
import { Module } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Getters](#getters) · [Guards](#guards) · [Models](#models)

## Constructors

### define

Since 0.0.1. Stability: unstable.

Defines a process module.

**Details**

`start` runs in a scope that lives as long as the devnet: processes it starts there stop with it. It returns an
`Instance`: `chain(name)` gives the fields added to each of its chains' handles. `attach`, when given, builds the
same instance in a worker from the manifest entries `manifest` returned, without starting anything; a module
without it cannot be attached to.

```ts
declare function define<C extends Contribution>(): <
  const Name extends string,
  Options = {},
  const Caps extends Capability = never,
  R = never
>(
  spec: {
    readonly name: Name
    readonly identifier?: string | undefined
    readonly requires?: ReadonlyArray<Caps> | undefined
    readonly dependsOn?: ReadonlyArray<{ readonly name: string }> | undefined
    readonly start?:
      | ((
        context: ModuleTypes.ModuleRuntimeContext,
        options: Options
      ) => Effect.Effect<ModuleTypes.ModuleInstance, DevnetError.DevnetError, Scope.Scope | R>)
      | undefined
    readonly attach?:
      | ((
        context: ModuleTypes.ModuleRuntimeContext,
        options: Options,
        entries: Readonly<Record<string, ModuleTypes.ManifestEntry>>
      ) => Effect.Effect<ModuleTypes.ModuleInstance, DevnetError.DevnetError, Scope.Scope>)
      | undefined
  }
) => <const Chains extends string, const O extends Options>(
  options: O & { readonly chains: ReadonlyArray<Chains> }
) => ModuleTypes.ProcessModule<Name, C, Chains, O, Caps, R>
```

**Example** (A module that adds a field to its chains)

```ts
import { Module } from "devnet/effect"
import { Effect } from "effect"

interface Greeter extends Module.Contribution {
  readonly effect: { readonly greeting: string }
  readonly promise: { readonly greeting: string }
}

export const greeter = Module.define<Greeter>()({
  name: "greeter",
  start: (context, options: { readonly word: string }) =>
    Effect.succeed({ chain: (chain) => ({ greeting: `${options.word}, ${chain}` }) })
})
```

### serve

Since 0.0.1. Stability: unstable.

Serves an HTTP app in this process until the scope closes, and returns the base URL it answers on.

**When to use**

Use to serve, from a module's `start`, a gateway, a mock API or a webhook sink next to the chains: `start`'s scope
lives as long as the devnet, so the server stops with it.

**Details**

It listens on `host` (`127.0.0.1` by default) and `port` (0 by default, a free one). The app reads the request
from `HttpServerRequest`; its other requirements become the effect's. With `requestLog: true` the server records
the method and path of every request it serves, and answers `GET /.devnet/requests` with them itself:
`servedRequests(url)` reads them, from any process that has the URL.

**Gotchas**

A port already in use fails with `PortUnavailable`. Workers that attach to the devnet do not run `start`: record
the URL in the instance's `manifest` and read it back in `attach`. The request log only grows: snapshots and
reverts leave it alone, so a test compares counts before and after.

```ts
declare function serve<E, R>(
  app: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
  options?: {
    readonly host?: string | undefined
    readonly port?: number | undefined
    readonly requestLog?: boolean | undefined
  }
): Effect.Effect<string, DevnetError.DevnetError, Exclude<R, HttpServerRequest.HttpServerRequest> | Scope.Scope>
```

**Example** (A module that serves a gateway)

```ts
import { Module } from "devnet/effect"
import { Effect } from "effect"
import { HttpServerResponse } from "effect/http"

interface Gateway extends Module.Contribution {
  readonly effect: { readonly gateway: { readonly url: string } }
  readonly promise: { readonly gateway: { readonly url: string } }
}

export const gateway = Module.define<Gateway>()({
  name: "gateway",
  start: () =>
    Effect.map(Module.serve(Effect.succeed(HttpServerResponse.text("ok"))), (url) => ({
      chain: () => ({ gateway: { url } }),
      manifest: () => ({ url })
    }))
})
```

## Getters

### servedRequests

Since 0.0.6. Stability: unstable.

Returns the requests a server started by `serve` with `requestLog: true` served, oldest first.

**When to use**

Use to assert how often a module's gateway, mock API or webhook sink was called, such as a test that checks a
cached lookup did not ask the gateway again. Filter by `path` for one route.

**Details**

It reads the server's log over HTTP, so a worker that only has the URL (from the module's manifest) reads it too.
A server without `requestLog`, or a URL nothing answers on, fails with `TransportFailed`.

```ts
declare function servedRequests(url: string): Effect.Effect<ReadonlyArray<ServedRequest>, DevnetError.DevnetError>
```

**Example** (Counting a route's requests)

```ts
import { Module } from "devnet/effect"
import { Effect } from "effect"
import { HttpServerResponse } from "effect/http"

const program = Effect.gen(function*() {
  const url = yield* Module.serve(Effect.succeed(HttpServerResponse.text("ok")), { requestLog: true })
  yield* Effect.promise(() => fetch(`${url}/dns/query`, { method: "POST" }))
  const served = yield* Module.servedRequests(url)
  return served.filter((request) => request.path.startsWith("/dns/")).length // 1
})
```

## Guards

### isModule

Since 0.0.1. Stability: unstable.

Checks whether a value is a module (a process module or a setup module).

```ts
declare function isModule(u: unknown): u is ModuleTypes.AnyModule
```

## Models

### Contribution

Since 0.0.1. Stability: unstable.

What a module adds to the types of its chains' handles, as a type-level function of the devnet, the chain and the
options (`this["Chain"]`, `this["Options"]`): `effect` for the Effect handle, `promise` for the Promise one.

```ts
interface Contribution {
  readonly DevnetId: string
  readonly Chain: string
  readonly Family: FamilyName
  readonly Options: unknown
  readonly promise: unknown
  readonly effect: unknown
  readonly services: unknown
  readonly devnetEffect: unknown
  readonly devnetPromise: unknown
}
```

**Members**

- `devnetEffect`: Members it adds to the devnet's Effect handle itself, under a reserved name such as `relayer`.
- `devnetPromise`: Members it adds to the devnet's Promise handle itself.

### Instance

Since 0.0.1. Stability: unstable.

What a started module gives the devnet.

```ts
type Instance = ModuleTypes.ModuleInstance
```

### ManifestEntry

Since 0.0.1. Stability: unstable.

What a module records about itself on one chain, for workers that attach.

```ts
type ManifestEntry = ModuleTypes.ManifestEntry
```

### Module

Since 0.0.1. Stability: unstable.

A process module enabled on some chains, with its options.

```ts
interface Module<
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
```

**Members**

- `identifier`: Its identity in errors and manifests, such as `"devnet/aa"`.

### Runner

Since 0.0.1. Stability: unstable.

Runs an effect for a module's Promise field, under the Promise handle's rejection contract.

```ts
type Runner = ModuleTypes.ModuleRunner
```

### ServedRequest

Since 0.0.6. Stability: unstable.

A request a server started by `serve` with `requestLog` served: its method and its path with the query.

```ts
interface ServedRequest {
  readonly method: string
  readonly path: string
}
```

### StartContext

Since 0.0.1. Stability: unstable.

What a module gets when it starts.

```ts
type StartContext = ModuleTypes.ModuleRuntimeContext
```
