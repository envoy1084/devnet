/**
 * The module cache: each setup module on each chain is a layer of chain state, stored as a state file and keyed by
 * everything that decides it, so a run starts from the deepest layer still valid and runs only the setups after it.
 *
 * @since 0.0.1
 */
import * as Config from "effect/Config"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import { createHash } from "node:crypto"
import { matchesGlob } from "node:path"
import { keccak256 } from "viem"

import * as DevnetError from "../DevnetError.ts"
import * as StateFile from "../StateFile.ts"
import { canonicalValue } from "./fingerprint.ts"
import { packageVersion } from "./manifest.ts"
import { contractsIn, decode } from "./moduleData.ts"
import type { AnySetupModule } from "./moduleTypes.ts"
import { type RecordedInput, valueHash } from "./setupContext.ts"
import type { Input } from "./setupContextTypes.ts"
import { runtimeOf } from "./setupModule.ts"
import { type ChainRun, orderOn, runChain, type SetupEntry } from "./setupPipeline.ts"
import * as StateFileIo from "./stateFileIo.ts"

/**
 * How setup modules use the cache: `"use"` reads it and builds what is missing, `"frozen"` fails on anything missing
 * or stale (for CI), `"off"` neither reads nor writes it.
 *
 * @since 0.0.1
 */
export type Mode = "use" | "frozen" | "off"

/**
 * The cache mode; `undefined` reads `DEVNET_CACHE` (`"use"` when unset).
 *
 * @internal
 */
export const CacheMode: Context.Reference<Mode | undefined> = Context.Reference<Mode | undefined>(
  "devnet/SetupModule/CacheMode",
  { defaultValue: () => undefined }
)

/**
 * The cache directory; `undefined` reads `DEVNET_CACHE_DIR` (its `modules` directory), then `.devnet/cache` in the
 * working directory.
 *
 * @internal
 */
export const CacheDirectory: Context.Reference<string | undefined> = Context.Reference<string | undefined>(
  "devnet/SetupModule/CacheDirectory",
  { defaultValue: () => undefined }
)

const invalidMode = (value: string) =>
  new DevnetError.DevnetError({
    module: "SetupModule",
    method: "cache",
    reason: new DevnetError.InvalidConfig({
      path: "DEVNET_CACHE",
      description: `"${value}" is not a cache mode; use "use", "frozen" or "off"`
    })
  })

const settings = Effect.gen(function*() {
  const path = yield* Path.Path
  const configuredMode = yield* CacheMode
  const envMode = Option.getOrElse(yield* Config.option(Config.String("DEVNET_CACHE")), () => "use")
  const mode = configuredMode ?? envMode
  if (mode !== "use" && mode !== "frozen" && mode !== "off") return yield* invalidMode(mode)
  const configured = yield* CacheDirectory
  const root = yield* Config.option(Config.String("DEVNET_CACHE_DIR"))
  const directory = configured ??
    (Option.isSome(root) ? path.join(root.value, "modules") : path.resolve(".devnet", "cache"))
  return { mode: mode as Mode, directory }
}).pipe(Effect.orDie)

const sha256 = (text: string | Uint8Array) => createHash("sha256").update(text).digest("hex")
const canonical = (value: unknown) => JSON.stringify(canonicalValue(value))

// Every included file by its path relative to the directory, sorted, with its content's hash.
const directoryHash = Effect.fnUntraced(function*(directory: string, include: ReadonlyArray<string>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const entries = yield* fs.readDirectory(directory, { recursive: true }).pipe(Effect.orDie)
  const files: Array<readonly [string, string]> = []
  for (const entry of entries.map((entry) => entry.split(path.sep).join("/")).sort()) {
    if (include.length > 0 && !include.some((pattern) => matchesGlob(entry, pattern))) continue
    const absolute = path.join(directory, entry)
    const info = yield* fs.stat(absolute).pipe(Effect.orDie)
    if (info.type !== "File") continue
    files.push([entry, sha256(yield* fs.readFile(absolute).pipe(Effect.orDie))])
  }
  return sha256(canonical(files))
})

const staticInputs = Effect.fnUntraced(function*(inputs: Readonly<Record<string, Input>>) {
  const fs = yield* FileSystem.FileSystem
  const hashes: Record<string, string> = {}
  for (const [name, input] of Object.entries(inputs)) {
    hashes[name] = "path" in input
      ? sha256(yield* fs.readFile(input.path).pipe(Effect.orDie))
      : "directory" in input
      ? yield* directoryHash(input.directory, input.include ?? [])
      : "value" in input
      ? valueHash(input.value)
      : sha256(canonical({ abi: input.abi, bytecode: input.bytecode }))
  }
  return hashes
})

/**
 * What the cache stores with each layer, in its state file's manifest.
 *
 * @internal
 */
interface Layer {
  readonly format: 1
  readonly staticKey: string
  readonly resolvedKey: string
  readonly module: string
  readonly chain: string
  readonly entry: SetupEntry
}

const decodeManifest = Schema.decodeUnknownEffect(Schema.fromJsonString(StateFile.Manifest))

// The layer a state file's manifest records, read without the state itself; none for a missing or unreadable one.
const layerAt = (file: string) =>
  StateFileIo.readText(StateFileIo.manifestPathOf(file)).pipe(
    Effect.flatMap(decodeManifest),
    Effect.map((manifest) => manifest.modules.layer as Layer | undefined),
    Effect.orElseSucceed(() => undefined)
  )

const resolve = (staticKey: string, inputs: ReadonlyArray<RecordedInput>) => sha256(staticKey + canonical(inputs))

// A layer is still valid when every file its setup read has the hash it had.
const stillValid = Effect.fnUntraced(function*(inputs: ReadonlyArray<RecordedInput>) {
  const fs = yield* FileSystem.FileSystem
  for (const input of inputs) {
    if (input.kind !== "file") continue
    const bytes = yield* Effect.option(fs.readFile(input.path))
    if (Option.isNone(bytes) || sha256(bytes.value) !== input.sha256) return false
  }
  return true
})

const frozenMiss = (path: string, module: string, chain: string, why: string) =>
  new DevnetError.DevnetError({
    module: "SetupModule",
    method: "cache",
    chain,
    reason: new DevnetError.StateInvalid({
      path,
      field: "cache",
      description:
        `has no valid layer for module "${module}" on chain "${chain}" (${why}); DEVNET_CACHE=frozen never builds one`
    })
  })

const codeMismatch = (chain: string, label: string, address: string, expected: string, actual: string) =>
  new DevnetError.DevnetError({
    module: "SetupModule",
    method: "cache",
    chain,
    reason: new DevnetError.CodeMismatch({ label, address, expected, actual })
  })

/**
 * Runs a chain's setup modules through the cache: finds the deepest valid layer, loads its state into the chain,
 * runs the setups after it and stores a layer for each.
 *
 * @internal
 */
export const runCached = Effect.fnUntraced(function*(
  modules: ReadonlyArray<AnySetupModule>,
  run: ChainRun,
  chain: {
    /** Everything about the chain that decides its state before any module (its canonical declaration). */
    readonly fingerprint: unknown
    readonly anvil: { readonly version: string; readonly commit: string | undefined }
    /** A fork without a pinned block follows its upstream, so it is never cached. */
    readonly cacheable: boolean
    /** What each layer keeps: the accounts and the head, or the whole history too. */
    readonly kind: "accounts" | "full"
  }
) {
  const { directory, mode } = yield* settings
  if (mode === "off" || !chain.cacheable) return yield* runChain(modules, run)

  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const ordered = orderOn(modules, run.chain.name)
  const resolved = new Map<string, string>()

  const staticKeyOf = Effect.fnUntraced(function*(module: AnySetupModule, index: number) {
    const runtime = runtimeOf(module)
    return sha256(canonical({
      format: 1,
      // Only a full layer adds its kind, so the keys of existing accounts layers stay as they were.
      ...(chain.kind === "full" ? { kind: chain.kind } : {}),
      devnetVersion: packageVersion,
      anvil: chain.anvil,
      chain: chain.fingerprint,
      module: {
        identifier: module.identifier,
        name: module.name,
        version: module.version,
        options: runtime.encodedOptions,
        inputs: yield* staticInputs(runtime.inputs)
      },
      parent: index === 0 ? null : resolved.get(ordered[index - 1]!.name)!,
      deps: module.dependsOn.flatMap((dependency) => {
        const key = resolved.get(dependency.name)
        return key === undefined ? [] : [key]
      })
    }))
  })
  const fileOf = (staticKey: string) => path.join(directory, staticKey, "layer.state.json.gz")

  // The deepest valid prefix of layers, from their manifests.
  const prefix: Array<{ readonly module: string; readonly file: string; readonly layer: Layer }> = []
  for (const [index, module] of ordered.entries()) {
    const staticKey = yield* staticKeyOf(module, index)
    const file = fileOf(staticKey)
    const layer = yield* layerAt(file)
    const valid = layer !== undefined && (yield* stillValid(layer.entry.inputs))
    if (!valid) {
      if (mode === "frozen") {
        return yield* frozenMiss(
          file,
          module.name,
          run.chain.name,
          layer === undefined ? "missing" : "an input changed"
        )
      }
      break
    }
    resolved.set(module.name, layer!.resolvedKey)
    prefix.push({ module: module.name, file, layer: layer! })
  }
  // Only the deepest layer is loaded, so only its state is read and checked against its hash; one that fails the
  // check gives way to the layer before it.
  let deepest: StateFile.StateFile | undefined
  while (prefix.length > 0) {
    const last = prefix.at(-1)!
    const read = yield* Effect.option(StateFile.read(last.file))
    if (Option.isSome(read)) {
      deepest = read.value
      break
    }
    if (mode === "frozen") return yield* frozenMiss(last.file, last.module, run.chain.name, "missing")
    prefix.pop()
    resolved.delete(last.module)
  }
  const hits = new Map(prefix.map(({ layer, module }) => [module, layer.entry] as const))

  if (deepest !== undefined) yield* StateFile.load(deepest, run.handle)
  if (mode === "frozen") {
    // Every layer came from the cache: check that each contract's code is the code its setup deployed.
    for (const entry of hits.values()) {
      for (const ref of contractsIn(decode(entry))) {
        if (ref.codeHash === undefined) continue
        const code = yield* run.handle.use((client) => client.getCode({ address: ref.address }))
        const actual = code === undefined ? "none" : keccak256(code)
        if (actual !== ref.codeHash) {
          return yield* codeMismatch(run.chain.name, ref.label, ref.address, ref.codeHash, actual)
        }
      }
    }
  }

  return yield* runChain(modules, run, {
    cached: hits,
    onSetup: (module, entry) =>
      Effect.gen(function*() {
        const index = ordered.indexOf(module)
        const staticKey = yield* staticKeyOf(module, index)
        const resolvedKey = resolve(staticKey, entry.inputs)
        resolved.set(module.name, resolvedKey)
        const layer: Layer = { format: 1, staticKey, resolvedKey, module: module.name, chain: run.chain.name, entry }
        const dumped = yield* StateFile.dump(run.handle, { kind: chain.kind })
        yield* StateFile.write(dumped, {
          directory: path.join(directory, staticKey),
          name: "layer",
          modules: { layer: JSON.parse(JSON.stringify(layer)) }
        })
      }).pipe(
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.provideService(Path.Path, path),
        Effect.withSpan("SetupModule.cache.write", { attributes: { module: module.name } })
      )
  })
})
