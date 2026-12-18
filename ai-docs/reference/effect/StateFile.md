# devnet/effect/StateFile

State files: a chain's accounts and head, saved to disk and loaded back.

A state file is a slim anvil dump (code, storage, balance and nonce of every account, and the head block's
environment, without the block and transaction history) in canonical form, gzipped, next to a manifest that says
which anvil, chain, hardfork and head it came from and the hash of its contents. The same chain state always gives
the same bytes, so state files can be committed and cached by hash. Writes are atomic: a reader that sees a
manifest sees a complete file.

```ts
import { StateFile } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Guards](#guards) · [Models](#models) · [Schemas](#schemas) · [Utils](#utils)

## Constructors

### dump

Since 0.0.1. Stability: unstable.

Dumps a running chain's state: slim (accounts and head) by default, or `"full"` with its history.

**Details**

The slim dump drops the blocks, transactions and historical states without decoding them, so a chain whose full
dump is larger than the longest JavaScript string still dumps. Receipts and logs of past blocks are not in a slim
dump; a chain loaded from one starts at the same head, with an empty history.

```ts
declare function dump(
  chain: Chain.Handle<string, any>,
  options?: { readonly kind?: "accounts" | "full" | undefined } | undefined
): Effect.Effect<
  {
    json: Uint8Array<ArrayBufferLike> | Uint8Array<ArrayBuffer>
    manifest: {
      readonly format: 1
      readonly kind: "accounts" | "full"
      readonly devnet: string
      readonly anvil: { readonly version: string; readonly commit: string }
      readonly chain: { readonly id: number; readonly family: string; readonly hardfork: string }
      readonly fork: { readonly chainId: number; readonly blockNumber: bigint } | null
      readonly head: { readonly number: bigint; readonly timestamp: bigint; readonly baseFeePerGas: bigint | null }
      readonly accounts: number
      readonly sha256: string
      readonly bytes: number
      readonly modules: { readonly [x: string]: unknown }
    }
  },
  DevnetError.DevnetError,
  never
>
```

### read

Since 0.0.1. Stability: unstable.

Reads a state file from its `.state.json.gz` path and checks its manifest and its contents' hash.

```ts
declare function read(path: string): Effect.Effect<StateFile, DevnetError.DevnetError, FileSystem.FileSystem>
```

### write

Since 0.0.1. Stability: unstable.

Writes a dump as `<directory>/<name>.state.json.gz` and its manifest, atomically: each file is written to a
temporary file, synced and renamed, the manifest last. The same dump always gives the same bytes.

```ts
declare function write(
  dumped: Dumped,
  options: {
    readonly directory: string
    readonly name: string
    readonly modules?: Readonly<Record<string, unknown>> | undefined
  }
): Effect.Effect<StateFile, never, FileSystem.FileSystem | Path>
```

## Guards

### isStateFile

Since 0.0.1. Stability: unstable.

Checks whether a value is a `StateFile`.

```ts
declare function isStateFile(u: unknown): u is StateFile
```

## Models

### Dumped

Since 0.0.1. Stability: unstable.

A dumped chain state in memory, before it is written.

```ts
interface Dumped {
  readonly json: Uint8Array
  readonly manifest: Manifest
}
```

**Members**

- `json`: The canonical uncompressed JSON.

### Manifest (type)

Since 0.0.1. Stability: unstable.

A state file's manifest.

```ts
type Manifest = typeof Manifest.Type
```

### StateFile

Since 0.0.1. Stability: unstable.

A state file on disk: `<name>.state.json.gz` and its `<name>.state.manifest.json`.

```ts
interface StateFile extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: typeof TypeId
  readonly path: string
  readonly manifestPath: string
  readonly manifest: Manifest
}
```

### Target

Since 0.0.1. Stability: unstable.

What a state file is checked against before it is loaded.

```ts
interface Target {
  readonly chainId: number
  readonly family: string
  readonly hardfork: string
  readonly anvil: string
}
```

**Members**

- `anvil`: The running anvil's version, such as `"1.10.1"`.

## Schemas

### Manifest

Since 0.0.1. Stability: unstable.

The schema of a state file's manifest: JSON with bigints as decimal strings.

```ts
const Manifest = Schema.Struct({
  format: Schema.Literal(1),
  /** `"accounts"` (slim, the default) or `"full"` (with the block and transaction history). */
  kind: Schema.Literals(["accounts", "full"]),
  /** The devnet version that wrote it. */
  devnet: Schema.String,
  anvil: Schema.Struct({ version: Schema.String, commit: Schema.String }),
  chain: Schema.Struct({ id: Schema.Number, family: Schema.String, hardfork: Schema.String }),
  fork: Schema.NullOr(Schema.Struct({ chainId: Schema.Number, blockNumber: Schema.BigIntFromString })),
  head: Head,
  accounts: Schema.Number,
  /** The SHA-256 of the uncompressed JSON. */
  sha256: Schema.String,
  /** The size of the uncompressed JSON. */
  bytes: Schema.Number,
  /** What plan 009's module cache records; opaque here. */
  modules: Schema.Record(Schema.String, Schema.Unknown)
})
```

## Utils

### load

Since 0.0.1. Stability: unstable.

Loads a state file into a running chain (`anvil_loadState`), on top of its current state.

```ts
declare function load(
  chain: Chain.Handle<string, any>
): (self: StateFile) => Effect.Effect<void, DevnetError.DevnetError, FileSystem.FileSystem>
declare function load(
  self: StateFile,
  chain: Chain.Handle<string, any>
): Effect.Effect<void, DevnetError.DevnetError, FileSystem.FileSystem>
```

### prepare

Since 0.0.1. Stability: unstable.

Writes the plain JSON `--load-state` reads (anvil cannot read gzip) once per content hash, under the devnet data
directory, and returns its path.

```ts
declare function prepare(self: StateFile): Effect.Effect<{ loadStatePath: string }, never, FileSystem.FileSystem | Path>
```

### validate

Since 0.0.1. Stability: unstable.

Checks that a state file fits the chain it will be loaded into: chain id, family and hardfork, and the anvil
version.

**Details**

The same anvil minor version is fine; a newer running anvil of the same major version loads it with a warning;
an older running anvil, or another major version, is refused, since a dump of a newer anvil may not load.

```ts
declare function validate(target: Target): (self: StateFile) => Effect.Effect<StateFile, DevnetError.DevnetError>
declare function validate(self: StateFile, target: Target): Effect.Effect<StateFile, DevnetError.DevnetError>
```
