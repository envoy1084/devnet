# devnet/effect/Bundler

The bundler behind the `aa` module, as a declaration (`Bundler.dev(options)`) and the contract its backends
implement: the in-process dev bundler is built in; Alto and Rundler register their own backends.

```ts
import { Bundler } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Combinators](#combinators) · [Constructors](#constructors) · [Guards](#guards) · [Models](#models)

## Combinators

### backendOf

Since 0.0.1. Stability: unstable.

The backend registered for a declaration's kind; `Unsupported` when none is.

```ts
declare function backendOf(declaration: Declaration): Effect.Effect<Backend, DevnetError.DevnetError>
```

## Constructors

### alto

Since 0.0.1. Stability: unstable.

Pimlico's Alto (the user's `@pimlico/alto` 0.0.21, patched for anvil as it loads), with its options. Its
implementation loads when an Alto bundler first starts.

```ts
declare function alto(options?: Alto.Options): Declaration
```

### dev

Since 0.0.1. Stability: unstable.

The in-process dev bundler, with its options.

```ts
declare function dev(options?: DevOptions): Declaration
```

### register

Since 0.0.1. Stability: unstable.

Registers a backend for its kind, replacing any before it.

```ts
declare function register(backend: Backend): Backend
```

### rundler

Since 0.0.1. Stability: unstable.

Alchemy's Rundler 0.11 (the sha256-pinned release binary, downloaded on first use), with its options. Its
implementation loads when a Rundler bundler first starts.

```ts
declare function rundler(options?: Rundler.Options): Declaration
```

## Guards

### isDeclaration

Since 0.0.1. Stability: unstable.

Checks whether a value is a bundler declaration.

```ts
declare function isDeclaration(u: unknown): u is Declaration
```

## Models

### Backend

Since 0.0.1. Stability: unstable.

What a bundler implementation provides.

```ts
interface Backend {
  readonly kind: Kind
  readonly start: (input: BackendInput) => Effect.Effect<Started, DevnetError.DevnetError, Scope.Scope>
}
```

### BackendInput

Since 0.0.1. Stability: unstable.

What a backend gets to start a bundler on one chain.

```ts
interface BackendInput {
  readonly chain: Chain.Handle<string, any>
  readonly entryPoints: ReadonlyArray<{ readonly version: DevBundler.EntryPointVersion; readonly address: Address }>
  readonly options: unknown
}
```

### Declaration

Since 0.0.1. Stability: unstable.

Which bundler `aa` starts on each of its chains, with that bundler's options. Plain data: it is part of the
module's options.

```ts
interface Declaration {
  readonly [TypeId]: typeof TypeId
  readonly kind: Kind
  readonly options: unknown
}
```

### DevOptions

Since 0.0.1. Stability: unstable.

The options of the dev bundler under `aa`: those of `DevBundler.make`, without what `aa` decides (the chain, the
EntryPoints and the HTTP server, which `aa` shares with the paymaster).

```ts
type DevOptions = Omit<DevBundler.Options, "rpc" | "entryPoints" | "http">
```

### Kind

Since 0.0.1. Stability: unstable.

A bundler implementation.

```ts
type Kind = "dev" | "alto" | "rundler"
```

### Started

Since 0.0.1. Stability: unstable.

A bundler a backend started: its viem transport, the EntryPoints it serves, and how to make queued operations land
(`flush`) and catch up after the chain reverted (`resync`). An in-process bundler gives `routes` to serve on the
chain's server; one with its own server gives its `url`.

```ts
interface Started {
  readonly transport: Transport
  readonly entryPoints: ReadonlyArray<{ readonly version: DevBundler.EntryPointVersion; readonly address: Address }>
  readonly flush: Effect.Effect<void, DevnetError.DevnetError>
  readonly resync: Effect.Effect<void, DevnetError.DevnetError>
  readonly routes?: ((path: string) => Layer.Layer<never, never, HttpRouter.HttpRouter>) | undefined
  readonly url?: string | undefined
  readonly participant?: Isolation.Participant | undefined
  readonly logs?: Stream.Stream<Logs.LogLine> | undefined
}
```

**Members**

- `logs`: The lines of the processes it runs, merged into the devnet's logs.
