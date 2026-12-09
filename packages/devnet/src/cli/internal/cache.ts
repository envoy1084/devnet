/**
 * The module cache as the CLI sees it: where it is, which layers it holds, and starting a declaration in a cache
 * mode so setup modules build, reuse or check their layers.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Fs from "node:fs"
import * as Path from "node:path"

import type * as Devnet from "../../effect/Devnet.ts"
import type * as DevnetError from "../../effect/DevnetError.ts"
import { CacheDirectory, CacheMode, type Mode } from "../../effect/internal/moduleCache.ts"
import { startDeclaration } from "./start.ts"

/**
 * The cache directory: `out`, else `DEVNET_CACHE_DIR`'s `modules` directory, else `.devnet/cache`.
 *
 * @internal
 */
export const cacheDirectoryOf = (out: string | undefined): string => {
  if (out !== undefined) return Path.resolve(out)
  const root = process.env.DEVNET_CACHE_DIR
  return root === undefined || root === "" ? Path.resolve(".devnet", "cache") : Path.join(root, "modules")
}

/**
 * A cached layer: its key (directory name) and the module and chain it belongs to.
 *
 * @internal
 */
export interface CachedLayer {
  readonly key: string
  readonly directory: string
  readonly module: string | undefined
  readonly chain: string | undefined
  readonly bytes: number
  /** When the layer's state file was last written: a layer rebuilt under the same key has a new time. */
  readonly writtenAt: number
}

// The layer's state file manifest records which module on which chain wrote it.
const layerInfo = (directory: string): Pick<CachedLayer, "module" | "chain"> => {
  try {
    const manifest = JSON.parse(Fs.readFileSync(Path.join(directory, "layer.state.manifest.json"), "utf8")) as {
      readonly modules?: { readonly layer?: { readonly module?: string; readonly chain?: string } }
    }
    return { module: manifest.modules?.layer?.module, chain: manifest.modules?.layer?.chain }
  } catch {
    return { module: undefined, chain: undefined }
  }
}

const writtenAt = (directory: string) => {
  try {
    return Fs.statSync(Path.join(directory, "layer.state.json.gz")).mtimeMs
  } catch {
    return 0
  }
}

/**
 * Each layer's write time by key, to tell the layers a run built from those it reused.
 *
 * @internal
 */
export const writeTimes = (layers: ReadonlyArray<CachedLayer>): ReadonlyMap<string, number> =>
  new Map(layers.map((layer) => [layer.key, layer.writtenAt]))

const sizeOf = (directory: string) =>
  Fs.readdirSync(directory).reduce((total, name) => total + Fs.statSync(Path.join(directory, name)).size, 0)

/**
 * The layers in a cache directory, by key.
 *
 * @internal
 */
export const listLayers = (directory: string): ReadonlyArray<CachedLayer> => {
  if (!Fs.existsSync(directory)) return []
  return Fs.readdirSync(directory, { withFileTypes: true })
    // A dot directory is a refresh's set-aside captures, not a layer.
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => {
      const path = Path.join(directory, entry.name)
      return { key: entry.name, directory: path, ...layerInfo(path), bytes: sizeOf(path), writtenAt: writtenAt(path) }
    })
    .sort((a, b) => a.key.localeCompare(b.key))
}

/**
 * Starts a declaration in a cache mode, lets its setup modules run, and stops it.
 *
 * @internal
 */
export const runSetups = (
  declaration: Devnet.Devnet.Any,
  mode: Mode,
  directory: string
): Effect.Effect<void, DevnetError.DevnetError> =>
  Effect.scoped(Effect.asVoid(startDeclaration(declaration))).pipe(
    Effect.provideService(CacheMode, mode),
    Effect.provideService(CacheDirectory, directory)
  ) as Effect.Effect<void, DevnetError.DevnetError, never>

/**
 * Whether a failure is the cache refusing to build in `frozen` mode: a missing or stale layer.
 *
 * @internal
 */
export const isFrozenMiss = (error: DevnetError.DevnetError): boolean =>
  error.reason._tag === "StateInvalid" && error.reason.field === "cache"
