/**
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import { createHash, randomUUID } from "node:crypto"
import * as zlib from "node:zlib"

import { DataDir } from "./dataDir.ts"

const suffix = ".state.json.gz"

/** @internal */
export const manifestPathOf = (path: string): string =>
  path.endsWith(suffix) ? `${path.slice(0, -suffix.length)}.state.manifest.json` : `${path}.manifest.json`

/** @internal */
export const paths = Effect.fnUntraced(function*(directory: string, name: string) {
  const path = yield* Path.Path
  const file = path.join(directory, `${name}${suffix}`)
  return { path: file, manifestPath: manifestPathOf(file) }
})

/**
 * Writes a file atomically: to a temporary file next to it, synced, then renamed over it. A concurrent writer of the
 * same bytes converges on the same file.
 *
 * @internal
 */
export const writeAtomic = Effect.fnUntraced(function*(target: string, bytes: Uint8Array) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const directory = path.dirname(target)
  yield* fs.makeDirectory(directory, { recursive: true })
  const temporary = path.join(directory, `.tmp-${randomUUID()}`)
  yield* Effect.scoped(Effect.gen(function*() {
    const file = yield* fs.open(temporary, { flag: "w" })
    yield* file.writeAll(bytes)
    yield* file.sync
  }))
  yield* fs.rename(temporary, target)
}, Effect.orDie)

/** @internal */
export const readText = (path: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString(path))

/** @internal */
export const readBytes = (path: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFile(path))

/**
 * The plain JSON of a state file at `<DataDir>/state/<sha256>.json`, written once per hash.
 *
 * @internal
 */
export const prepare = Effect.fnUntraced(function*(gzipPath: string, hash: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const target = path.join(yield* DataDir, "state", `${hash}.json`)
  // A file already there is trusted only when its bytes still have the hash its name claims.
  const existing = yield* Effect.option(fs.readFile(target))
  if (Option.isSome(existing) && createHash("sha256").update(existing.value).digest("hex") === hash) return target
  const gzipped = yield* fs.readFile(gzipPath).pipe(Effect.orDie)
  yield* writeAtomic(target, zlib.gunzipSync(gzipped))
  return target
})
