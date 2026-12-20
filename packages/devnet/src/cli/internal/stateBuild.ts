/**
 * `devnet state build`: builds every setup module's cached layer for one or more declarations, or with `--check`
 * builds nothing and fails when a layer is missing or stale (the CI gate for a committed cache), or with
 * `--determinism` builds everything twice from nothing and fails when the two caches differ.
 *
 * @since 0.0.1
 */
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Fs from "node:fs"
import * as Os from "node:os"
import * as Path from "node:path"

import type * as Devnet from "../../effect/Devnet.ts"
import { cacheDirectoryOf, isFrozenMiss, listLayers, runSetups, writeTimes } from "./cache.ts"
import { loadDeclaration } from "./declaration.ts"
import { CheckFailed, invalidConfig } from "./errors.ts"
import { json, table } from "./report.ts"

/**
 * The options of `devnet state build`.
 *
 * @internal
 */
export interface StateBuildOptions {
  readonly config: string | undefined
  /** The config module's exports to build, in order, in one process. */
  readonly exportNames: ReadonlyArray<string>
  readonly out: string | undefined
  readonly check: boolean
  readonly force: boolean
  readonly determinism: boolean
  readonly json: boolean
}

const kilobytes = (bytes: number) => `${(bytes / 1024).toFixed(1)} KiB`

const filesOf = (root: string): ReadonlyArray<string> =>
  Fs.existsSync(root)
    ? Fs.readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => Path.relative(root, Path.join(entry.parentPath, entry.name)).split(Path.sep).join("/"))
    : []

/**
 * The files, by path relative to `a` and `b`, that only one of the two directories holds or whose bytes differ,
 * sorted.
 *
 * @internal
 */
export const differingFiles = (a: string, b: string): ReadonlyArray<string> => {
  const left = new Set(filesOf(a))
  const right = new Set(filesOf(b))
  return [...new Set([...left, ...right])].sort().filter((file) =>
    !left.has(file) || !right.has(file) ||
    !Fs.readFileSync(Path.join(a, file)).equals(Fs.readFileSync(Path.join(b, file)))
  )
}

const buildAll = (declarations: ReadonlyArray<Devnet.Devnet.Any>, directory: string) =>
  Effect.forEach(declarations, (declaration) => runSetups(declaration, "use", directory), { discard: true })

// Two builds from nothing, in fresh directories: a layer whose bytes depend on the clock, the machine or the run would
// make its cache key lie.
const determinism = Effect.fnUntraced(function*(declarations: ReadonlyArray<Devnet.Devnet.Any>, asJson: boolean) {
  const root = yield* Effect.acquireRelease(
    Effect.sync(() => Fs.mkdtempSync(Path.join(Os.tmpdir(), "devnet-determinism-"))),
    (root) => Effect.sync(() => Fs.rmSync(root, { recursive: true, force: true }))
  )
  const [a, b] = [Path.join(root, "a"), Path.join(root, "b")]
  yield* buildAll(declarations, a)
  yield* buildAll(declarations, b)

  const differing = differingFiles(a, b)
  if (differing.length > 0) {
    return yield* new CheckFailed({
      check: "state build --determinism",
      problems: differing.map((file) => `${file}: differs between two builds`)
    })
  }
  const layers = listLayers(a).length
  if (asJson) return yield* Console.log(json({ layers, differing }))
  yield* Console.log(`state build --determinism: two builds match (${layers} layers)`)
}, Effect.scoped)

/**
 * Runs `devnet state build`.
 *
 * @internal
 */
export const stateBuild = Effect.fnUntraced(function*(options: StateBuildOptions) {
  if ([options.check, options.force, options.determinism].filter(Boolean).length > 1) {
    return yield* invalidConfig("state build", "flags", "--check, --force and --determinism exclude each other")
  }
  if (options.exportNames.length === 0) return yield* invalidConfig("state build", "--export", "names no export")
  const declarations = yield* Effect.forEach(options.exportNames, (exportName) =>
    Effect.map(
      loadDeclaration("state build", { config: options.config, exportName }),
      ({ declaration }) => declaration
    ))
  const names = declarations.map((declaration) => `"${declaration.identifier}"`).join(", ")
  if (options.determinism) return yield* determinism(declarations, options.json)

  const directory = cacheDirectoryOf(options.out)
  if (options.check) {
    yield* Effect.forEach(declarations, (declaration) => runSetups(declaration, "frozen", directory), {
      discard: true
    }).pipe(
      Effect.catchIf(
        isFrozenMiss,
        (error) => Effect.fail(new CheckFailed({ check: "state build --check", problems: [error.message] }))
      )
    )
    return yield* Console.log(`state build --check: every layer of ${names} is cached and valid`)
  }
  // Once, before every export builds: the exports share the directory, so a later build keeps an earlier one's layers.
  if (options.force) yield* Effect.sync(() => Fs.rmSync(directory, { recursive: true, force: true }))
  const before = writeTimes(listLayers(directory))
  const started = Date.now()
  yield* buildAll(declarations, directory)
  const layers = listLayers(directory)
  const rows = layers.map((layer) => ({
    module: layer.module ?? "?",
    chain: layer.chain ?? "?",
    key: layer.key.slice(0, 12),
    size: layer.bytes,
    status: before.get(layer.key) === layer.writtenAt ? "cached" : "built"
  }))
  if (options.json) {
    return yield* Console.log(
      json({ directory, exports: options.exportNames, durationMs: Date.now() - started, layers: rows })
    )
  }
  if (rows.length === 0) return yield* Console.log(`${names} has no setup modules: nothing to cache`)
  yield* Console.log(
    table(
      ["module", "chain", "key", "size", "status"],
      rows.map((row) => [row.module, row.chain, row.key, kilobytes(row.size), row.status])
    )
  )
  const built = rows.filter((row) => row.status === "built").length
  yield* Console.log(`\n${built} built, ${rows.length - built} cached, in ${directory} (${Date.now() - started} ms)`)
})
