/**
 * `devnet state build`: builds every setup module's cached layer for a declaration, or with `--check` builds nothing
 * and fails when a layer is missing or stale (the CI gate for a committed cache).
 *
 * @since 0.0.1
 */
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Fs from "node:fs"

import { cacheDirectoryOf, isFrozenMiss, listLayers, runSetups, writeTimes } from "./cache.ts"
import { loadDeclaration } from "./declaration.ts"
import { CheckFailed } from "./errors.ts"
import { json, table } from "./report.ts"

/**
 * The options of `devnet state build`.
 *
 * @internal
 */
export interface StateBuildOptions {
  readonly config: string | undefined
  readonly exportName: string
  readonly out: string | undefined
  readonly check: boolean
  readonly force: boolean
  readonly json: boolean
}

const kilobytes = (bytes: number) => `${(bytes / 1024).toFixed(1)} KiB`

/**
 * Runs `devnet state build`.
 *
 * @internal
 */
export const stateBuild = Effect.fnUntraced(function*(options: StateBuildOptions) {
  const { declaration } = yield* loadDeclaration("state build", options)
  const directory = cacheDirectoryOf(options.out)
  if (options.check) {
    yield* runSetups(declaration, "frozen", directory).pipe(
      Effect.catchIf(
        isFrozenMiss,
        (error) => Effect.fail(new CheckFailed({ check: "state build --check", problems: [error.message] }))
      )
    )
    return yield* Console.log(`state build --check: every layer of "${declaration.identifier}" is cached and valid`)
  }
  if (options.force) yield* Effect.sync(() => Fs.rmSync(directory, { recursive: true, force: true }))
  const before = writeTimes(listLayers(directory))
  const started = Date.now()
  yield* runSetups(declaration, "use", directory)
  const layers = listLayers(directory)
  const rows = layers.map((layer) => ({
    module: layer.module ?? "?",
    chain: layer.chain ?? "?",
    key: layer.key.slice(0, 12),
    size: layer.bytes,
    status: before.get(layer.key) === layer.writtenAt ? "cached" : "built"
  }))
  if (options.json) return yield* Console.log(json({ directory, durationMs: Date.now() - started, layers: rows }))
  if (rows.length === 0) return yield* Console.log(`"${declaration.identifier}" has no setup modules: nothing to cache`)
  yield* Console.log(
    table(
      ["module", "chain", "key", "size", "status"],
      rows.map((row) => [row.module, row.chain, row.key, kilobytes(row.size), row.status])
    )
  )
  const built = rows.filter((row) => row.status === "built").length
  yield* Console.log(`\n${built} built, ${rows.length - built} cached, in ${directory} (${Date.now() - started} ms)`)
})
