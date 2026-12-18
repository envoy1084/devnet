# devnet/effect/Binary

Finding and checking the binaries a devnet runs.

anvil comes from Foundry (`foundryup --install v1.10.1`), Rundler from its releases. `resolve` looks for a binary
in a fixed order (an explicit path, an environment variable, Foundry's install directory, `PATH`), runs it once
to read its version, and rejects versions outside the supported range with the command that installs a good one.
Results are cached by the binary's identity on disk, so replacing a binary is noticed, and failures are never
cached.

```ts
import { Binary } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constants](#constants) · [Getters](#getters) · [Guards](#guards) · [Layers](#layers) · [Models](#models) · [References](#references) · [Services](#services)

## Constants

### anvil

Since 0.0.1. Stability: unstable.

anvil, from Foundry: `DEVNET_ANVIL_BINARY`, Foundry's install directory, then `PATH`; version 1.10.1 or newer.

```ts
declare const anvil: Spec
```

### rundler

Since 0.0.1. Stability: unstable.

Rundler, the Alchemy bundler: `DEVNET_RUNDLER_BINARY`, then `PATH`, else the pinned 0.11.0 download.

**Gotchas**

Rundler prints no version, so devnet checks that the binary is Rundler (from its help text) and assumes the
pinned 0.11.0.

```ts
declare const rundler: Spec
```

## Getters

### capture

Since 0.0.1. Stability: unstable.

Runs a resolved binary for its output with the `Binary` service, once per identity and arguments.

**When to use**

Use to read output that only changes with the binary, such as anvil's `--markdown-help`.

```ts
declare function capture(
  binary: Resolved,
  args: ReadonlyArray<string>
): Effect.Effect<string, DevnetError.DevnetError, Binary>
```

### resolve

Since 0.0.1. Stability: unstable.

Finds a binary and checks its version with the `Binary` service.

```ts
declare function resolve(
  spec: Spec,
  options?: { readonly explicit?: string | undefined; readonly allowDownload?: boolean | undefined }
): Effect.Effect<Resolved, DevnetError.DevnetError, Binary>
```

**Example** (Resolving anvil on Node)

```ts
import { NodeServices } from "@effect/platform-node"
import { Binary } from "devnet/effect"
import { Effect, Layer } from "effect"
import { Digest } from "effect/crypto"
import { FetchHttpClient } from "effect/http"

const services = Binary.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer, Digest.layerWebCrypto))
)

const anvil = await Effect.runPromise(Binary.resolve(Binary.anvil).pipe(Effect.provide(services)))
console.log(anvil.path, anvil.versionText)
```

## Guards

### isResolved

Since 0.0.1. Stability: unstable.

Checks whether a value is a `Resolved` binary.

```ts
declare function isResolved(u: unknown): u is Resolved
```

## Layers

### layer

Since 0.0.1. Stability: unstable.

Provides `Binary` with the file system, path and process services of the platform.

```ts
declare const layer: Layer.Layer<
  Binary,
  never,
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | HttpClient.HttpClient
  | Digest.Digest
>
```

## Models

### Download

Since 0.0.1. Stability: unstable.

A pinned release to download when no binary is installed, by platform (`darwin-arm64`, `linux-x64`, …).

```ts
interface Download {
  readonly version: string
  readonly assets: Readonly<
    Record<string, {
      readonly url: string
      readonly sha256: string
      /** The path of the binary inside the archive. */
      readonly entry: string
    }>
  >
}
```

### Resolved

Since 0.0.1. Stability: unstable.

A binary that was found and whose version is supported.

```ts
interface Resolved extends Equal.Equal, Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [ResolvedTypeId]: typeof ResolvedTypeId
  readonly name: string
  readonly path: string
  readonly version: SemVer.SemVer
  readonly versionText: string
  readonly commit: string | undefined
  readonly source: Source
  readonly identity: string
}
```

**Members**

- `path`: The absolute path, with symbolic links resolved.
- `versionText`: The first line the binary printed for its version, for manifests and errors.
- `commit`: The commit the binary was built from, when it says.
- `identity`: `path:mtime:size`: two values are equal when they name the same file in the same state.

### Source

Since 0.0.1. Stability: unstable.

Where a binary was found: an explicit path, its environment variable, Foundry's install directory, `PATH`, a
download, or a container image.

```ts
type Source = "explicit" | "env" | "foundry" | "path" | "download" | "image"
```

### Spec

Since 0.0.1. Stability: unstable.

How to find, check and install one binary.

```ts
interface Spec {
  readonly name: string
  readonly env: string
  readonly foundry: boolean
  readonly versionArgs: ReadonlyArray<string>
  readonly parseVersion: (output: string) => Option.Option<{
    readonly version: SemVer.SemVer
    readonly text: string
    readonly commit: string | undefined
  }>
  readonly range: SemVerRange.SemVerRange
  readonly tested: string
  readonly hint: string
  readonly download: Download | undefined
}
```

**Members**

- `env`: The environment variable that points at the binary, such as `DEVNET_ANVIL_BINARY`.
- `foundry`: Whether to search Foundry's install directory (`$FOUNDRY_DIR/bin`, then `~/.foundry/bin`).
- `tested`: The newest version devnet is tested with; newer versions work with a warning.
- `hint`: How to install a supported version, appended to errors.

**See also**

- [`anvil`](Binary.md#anvil) and [`rundler`](Binary.md#rundler) for the binaries devnet runs

## References

### AllowDownload

Since 0.0.1. Stability: unstable.

Whether `resolve` may download a missing binary. `undefined` reads `DEVNET_DOWNLOAD` (`"1"` allows it).

```ts
declare const AllowDownload: Context.Reference<boolean | undefined>
```

### CacheDirectory

Since 0.0.1. Stability: unstable.

Where downloaded binaries are kept. `undefined` reads `DEVNET_CACHE_DIR`, then `$XDG_CACHE_HOME/devnet`, then
`~/.cache/devnet`.

```ts
declare const CacheDirectory: Context.Reference<string | undefined>
```

## Services

### Binary

Since 0.0.1. Stability: unstable.

Service that finds binaries, checks their versions and runs them for their output.

```ts
class Binary extends Context.Service<Binary, {
  /**
   * Finds a binary and checks its version.
   *
   * Fails with `BinaryNotFound` listing every place searched, or `VersionUnsupported`, both with the spec's
   * install hint.
   */
  readonly resolve: (spec: Spec, options?: {
    readonly explicit?: string | undefined
    readonly allowDownload?: boolean | undefined
  }) => Effect.Effect<Resolved, DevnetError.DevnetError>
  /** Runs a binary once per identity and arguments and returns its standard output; failures are not cached. */
  readonly capture: (binary: Resolved, args: ReadonlyArray<string>) => Effect.Effect<string, DevnetError.DevnetError>
}>()("devnet/Binary") {}
```

**See also**

- [`layer`](Binary.md#layer) for the implementation
