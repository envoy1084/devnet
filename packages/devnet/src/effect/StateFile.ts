/**
 * State files: a chain's accounts and head, saved to disk and loaded back.
 *
 * A state file is a slim anvil dump (code, storage, balance and nonce of every account, and the head block's
 * environment, without the block and transaction history) in canonical form, gzipped, next to a manifest that says
 * which anvil, chain, hardfork and head it came from and the hash of its contents. The same chain state always gives
 * the same bytes, so state files can be committed and cached by hash. Writes are atomic: a reader that sees a
 * manifest sees a complete file.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import { createHash } from "node:crypto"
import * as zlib from "node:zlib"
import type { Hex } from "viem"

import type { AnvilMetadata } from "../viem/actions/introspection.ts"

import type * as Chain from "./Chain.ts"
import * as DevnetError from "./DevnetError.ts"
import { packageVersion } from "./internal/manifest.ts"
import { slim, topLevelValues } from "./internal/slimState.ts"
import * as StateFileIo from "./internal/stateFileIo.ts"

const TypeId = "~devnet/effect/StateFile"

const Head = Schema.Struct({
  number: Schema.BigIntFromString,
  timestamp: Schema.BigIntFromString,
  baseFeePerGas: Schema.NullOr(Schema.BigIntFromString)
})

/**
 * The schema of a state file's manifest: JSON with bigints as decimal strings.
 *
 * @stability unstable
 * @category schemas
 * @since 0.0.1
 */
export const Manifest = Schema.Struct({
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

/**
 * A state file's manifest.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Manifest = typeof Manifest.Type

/**
 * A state file on disk: `<name>.state.json.gz` and its `<name>.state.manifest.json`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface StateFile extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: typeof TypeId
  readonly path: string
  readonly manifestPath: string
  readonly manifest: Manifest
}

/**
 * Checks whether a value is a `StateFile`.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isStateFile = (u: unknown): u is StateFile => Predicate.hasProperty(u, TypeId)

const Proto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  toJSON(this: StateFile) {
    return { _id: "StateFile", path: this.path, sha256: this.manifest.sha256 }
  }
}

const make = (path: string, manifestPath: string, manifest: Manifest): StateFile =>
  Object.assign(Object.create(Proto), { path, manifestPath, manifest })

/**
 * A dumped chain state in memory, before it is written.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Dumped {
  /** The canonical uncompressed JSON. */
  readonly json: Uint8Array
  readonly manifest: Manifest
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")

const invalid = (method: string, path: string, field: string, description: string, chain?: string) =>
  new DevnetError.DevnetError({
    module: "StateFile",
    method,
    chain,
    reason: new DevnetError.StateInvalid({ path, field, description })
  })

/**
 * Dumps a running chain's state: slim (accounts and head) by default, or `"full"` with its history.
 *
 * **Details**
 *
 * The slim dump drops the blocks, transactions and historical states without decoding them, so a chain whose full
 * dump is larger than the longest JavaScript string still dumps. Receipts and logs of past blocks are not in a slim
 * dump; a chain loaded from one starts at the same head, with an empty history.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const dump = Effect.fn("StateFile.dump")(function*(
  chain: Chain.Handle<string, any>,
  options?: { readonly kind?: "accounts" | "full" | undefined }
) {
  const gzipHex = yield* chain.use((client) => client.devnet.dumpState() as Promise<Hex>)
  return yield* fromDump(chain, gzipHex, options?.kind ?? "accounts")
})

/**
 * A dump from the gzip hex `anvil_dumpState` returned for `chain`, at any time before: the baseline keeps one.
 *
 * @internal
 */
export const fromDump = Effect.fnUntraced(function*(
  chain: Chain.Handle<string, any>,
  gzipHex: Hex,
  kind: "accounts" | "full"
) {
  const metadata = yield* chain.use((client) => client.devnet.metadata() as Promise<AnvilMetadata>)
  const parsed = yield* Effect.try({
    try: () => {
      const full = zlib.gunzipSync(Buffer.from(gzipHex.slice(2), "hex"))
      if (kind === "accounts") return slim(full)
      const block = JSON.parse(new TextDecoder().decode(topLevelValues(full, new Set(["block"])).get("block")))
      return { json: new Uint8Array(full), block, accounts: -1 }
    },
    catch: (cause) =>
      invalid("dump", `chain ${chain.name}`, "format", `anvil's dump could not be read: ${cause}`, chain.name)
  })
  const { block } = parsed
  const manifest: Manifest = {
    format: 1,
    kind,
    devnet: packageVersion,
    anvil: { version: metadata.clientVersion.replace(/^anvil\/v/, ""), commit: metadata.clientCommitSha },
    chain: { id: chain.chainId, family: chain.family, hardfork: chain.hardfork },
    fork: metadata.forkedNetwork === null
      ? null
      : { chainId: metadata.forkedNetwork.chainId, blockNumber: metadata.forkedNetwork.forkBlockNumber },
    head: {
      number: BigInt(block.number),
      timestamp: BigInt(block.timestamp),
      baseFeePerGas: block.basefee === undefined ? null : BigInt(block.basefee)
    },
    accounts: parsed.accounts,
    sha256: sha256(parsed.json),
    bytes: parsed.json.length,
    modules: {}
  }
  return { json: parsed.json, manifest } satisfies Dumped
})

/**
 * Writes a dump as `<directory>/<name>.state.json.gz` and its manifest, atomically: each file is written to a
 * temporary file, synced and renamed, the manifest last. The same dump always gives the same bytes.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const write = Effect.fn("StateFile.write")(function*(dumped: Dumped, options: {
  readonly directory: string
  readonly name: string
  readonly modules?: Readonly<Record<string, unknown>> | undefined
}) {
  const manifest = { ...dumped.manifest, modules: options.modules ?? dumped.manifest.modules }
  const paths = yield* StateFileIo.paths(options.directory, options.name)
  const encoded = yield* Schema.encodeEffect(Manifest)(manifest).pipe(Effect.orDie)
  yield* StateFileIo.writeAtomic(paths.path, zlib.gzipSync(dumped.json, { level: 9 }))
  yield* StateFileIo.writeAtomic(paths.manifestPath, new TextEncoder().encode(`${JSON.stringify(encoded, null, 2)}\n`))
  return make(paths.path, paths.manifestPath, manifest)
})

/**
 * Reads a state file from its `.state.json.gz` path and checks its manifest and its contents' hash.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const read = Effect.fn("StateFile.read")(function*(path: string) {
  const manifestPath = StateFileIo.manifestPathOf(path)
  const text = yield* StateFileIo.readText(manifestPath).pipe(
    Effect.mapError(() => invalid("read", path, "manifest", `no manifest at ${manifestPath}`))
  )
  const manifest = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Manifest))(text).pipe(
    Effect.mapError((cause) => invalid("read", path, "manifest", `the manifest is not valid: ${cause}`))
  )
  const gzipped = yield* StateFileIo.readBytes(path).pipe(
    Effect.mapError(() => invalid("read", path, "format", "the state file cannot be read"))
  )
  const json = yield* Effect.try({
    try: () => zlib.gunzipSync(gzipped),
    catch: () => invalid("read", path, "integrity", "the state file is not valid gzip")
  })
  if (json.length !== manifest.bytes || sha256(json) !== manifest.sha256) {
    return yield* invalid("read", path, "integrity", "its contents do not match the manifest's hash")
  }
  return make(path, manifestPath, manifest)
})

/**
 * What a state file is checked against before it is loaded.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Target {
  readonly chainId: number
  readonly family: string
  readonly hardfork: string
  /** The running anvil's version, such as `"1.10.1"`. */
  readonly anvil: string
}

const versionOf = (version: string) => version.split(/[.+-]/).slice(0, 2).map(Number) as [number, number]

/**
 * Checks that a state file fits the chain it will be loaded into: chain id, family and hardfork, and the anvil
 * version.
 *
 * **Details**
 *
 * The same anvil minor version is fine; a newer running anvil of the same major version loads it with a warning;
 * an older running anvil, or another major version, is refused, since a dump of a newer anvil may not load.
 *
 * @stability unstable
 * @category utilities
 * @since 0.0.1
 */
export const validate: {
  (target: Target): (self: StateFile) => Effect.Effect<StateFile, DevnetError.DevnetError>
  (self: StateFile, target: Target): Effect.Effect<StateFile, DevnetError.DevnetError>
} = ((...args: Array<any>) =>
  args.length === 1
    ? (self: StateFile) => validateImpl(self, args[0])
    : validateImpl(args[0], args[1])) as never

const validateImpl = (self: StateFile, target: Target): Effect.Effect<StateFile, DevnetError.DevnetError> =>
  Effect.gen(function*() {
    const { chain } = self.manifest
    const mismatch = chain.id !== target.chainId
      ? `chain id ${chain.id}, not ${target.chainId}`
      : chain.family !== target.family
      ? `family ${chain.family}, not ${target.family}`
      : chain.hardfork !== target.hardfork
      ? `hardfork ${chain.hardfork}, not ${target.hardfork}`
      : undefined
    if (mismatch !== undefined) return yield* invalid("validate", self.path, "chain", `it was written for ${mismatch}`)
    const [writerMajor, writerMinor] = versionOf(self.manifest.anvil.version)
    const [major, minor] = versionOf(target.anvil)
    if (major !== writerMajor || minor < writerMinor) {
      return yield* invalid(
        "validate",
        self.path,
        "version",
        `it was written by anvil ${self.manifest.anvil.version}, which anvil ${target.anvil} may not load`
      )
    }
    if (minor > writerMinor) {
      yield* Effect.logWarning(`state file ${self.path} was written by anvil ${self.manifest.anvil.version}`)
    }
    return self
  })

/**
 * Writes the plain JSON `--load-state` reads (anvil cannot read gzip) once per content hash, under the devnet data
 * directory, and returns its path.
 *
 * @stability unstable
 * @category utilities
 * @since 0.0.1
 */
export const prepare = Effect.fn("StateFile.prepare")(function*(self: StateFile) {
  return { loadStatePath: yield* StateFileIo.prepare(self.path, self.manifest.sha256) }
})

/**
 * Loads a state file into a running chain (`anvil_loadState`), on top of its current state.
 *
 * @stability unstable
 * @category utilities
 * @since 0.0.1
 */
export const load: {
  (
    chain: Chain.Handle<string, any>
  ): (self: StateFile) => Effect.Effect<void, DevnetError.DevnetError, FileSystem.FileSystem>
  (
    self: StateFile,
    chain: Chain.Handle<string, any>
  ): Effect.Effect<void, DevnetError.DevnetError, FileSystem.FileSystem>
} =
  ((...args: Array<any>) =>
    args.length === 1 ? (self: StateFile) => loadImpl(self, args[0]) : loadImpl(args[0], args[1])) as never

const loadImpl = Effect.fnUntraced(function*(self: StateFile, chain: Chain.Handle<string, any>) {
  const gzipped = yield* StateFileIo.readBytes(self.path).pipe(
    Effect.mapError(() => invalid("load", self.path, "format", "the state file cannot be read", chain.name))
  )
  const hex = `0x${Buffer.from(gzipped).toString("hex")}`
  yield* chain.use((client) => client.request({ method: "anvil_loadState" as never, params: [hex] as never }))
})
