/**
 * `devnet capture`: runs a declaration's capture modules against their fork RPCs and caches what they copied, or with
 * `--verify-only` checks the cached captures without any RPC.
 *
 * @since 0.0.1
 */
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Fs from "node:fs"
import * as Path from "node:path"
import * as Zlib from "node:zlib"

import type * as Devnet from "../../effect/Devnet.ts"
import { cacheDirectoryOf, type CachedLayer, isFrozenMiss, listLayers, runSetups, writeTimes } from "./cache.ts"
import { loadDeclaration } from "./declaration.ts"
import { CheckFailed, invalidConfig } from "./errors.ts"
import { json, table } from "./report.ts"

/**
 * The options of `devnet capture`.
 *
 * @internal
 */
export interface CaptureOptions {
  readonly config: string | undefined
  readonly exportName: string
  readonly out: string | undefined
  readonly envFile: string | undefined
  readonly verifyOnly: boolean
  readonly refresh: boolean
  readonly json: boolean
}

const captureIdentifier = "devnet/capture"

interface Encoded {
  readonly $bigint: string
}

/**
 * Why a layer captured just now does not keep its source's time, or `undefined` when it does: the dumped state's
 * clock, counted back to the chain's first block, must start at the fork block's timestamp, so signatures and time
 * locks the samples passed on the source still pass on the copy. Wall-clock chains and chains that do not start
 * empty cannot be counted back, and are not checked.
 */
const clockProblem = (layer: CachedLayer, declaration: Devnet.Devnet.Any): string | undefined => {
  const chain = declaration.chains[layer.chain ?? ""]
  if (chain === undefined || chain.timestampInterval === "wall-clock" || chain.source._tag !== "Empty") return undefined
  const manifest = JSON.parse(Fs.readFileSync(Path.join(layer.directory, "layer.state.manifest.json"), "utf8")) as {
    readonly modules: {
      readonly layer: {
        readonly entry: {
          readonly data: { readonly source: { readonly blockNumber: Encoded; readonly timestamp: Encoded } }
        }
      }
    }
  }
  const state = JSON.parse(
    Zlib.gunzipSync(Fs.readFileSync(Path.join(layer.directory, "layer.state.json.gz"))).toString("utf8")
  ) as { readonly block: { readonly number: string; readonly timestamp: string } }
  const fork = manifest.modules.layer.entry.data.source
  const blocks = BigInt(state.block.number) - (chain.source.number ?? BigInt(0))
  const start = BigInt(state.block.timestamp) - blocks * BigInt(chain.timestampInterval)
  const forkTime = BigInt(fork.timestamp.$bigint)
  if (start === forkTime) return undefined
  return `the captured state of ${layer.chain} starts at ${start}, but the fork block ${fork.blockNumber.$bigint} is at ${forkTime}: ` +
    `start the chain at the fork block's time, with anvil: { chain: { genesisTimestamp: ${forkTime}n } }`
}

/**
 * Runs `devnet capture`.
 *
 * @internal
 */
export const capture = Effect.fnUntraced(function*(options: CaptureOptions) {
  // Fork URLs usually come from the environment; load the file before the config reads it.
  if (options.envFile !== undefined) {
    const file = options.envFile
    yield* Effect.try({
      try: () => process.loadEnvFile(file),
      catch: () => invalidConfig("capture", file, "could not be read as an env file")
    })
  }
  const { declaration } = yield* loadDeclaration("capture", options)
  const names = declaration.modules.filter((module) => module.identifier === captureIdentifier).map((module) =>
    module.name
  )
  if (names.length === 0) {
    return yield* invalidConfig("capture", declaration.identifier, "has no capture modules")
  }
  const directory = cacheDirectoryOf(options.out)
  if (options.verifyOnly) {
    yield* runSetups(declaration, "frozen", directory).pipe(
      Effect.catchIf(
        isFrozenMiss,
        (error) => Effect.fail(new CheckFailed({ check: "capture --verify-only", problems: [error.message] }))
      )
    )
    return yield* Console.log(`capture --verify-only: ${names.join(", ")} cached and valid`)
  }
  // A refresh sets the cached captures aside, so the run captures again; they come back if it fails.
  const asideRoot = Path.join(directory, `.refresh-${process.pid}`)
  const aside = options.refresh
    ? listLayers(directory).filter((layer) => layer.module !== undefined && names.includes(layer.module))
    : []
  if (aside.length > 0) {
    Fs.mkdirSync(asideRoot, { recursive: true })
    for (const layer of aside) Fs.renameSync(layer.directory, Path.join(asideRoot, layer.key))
  }
  const restore = Effect.sync(() => {
    for (const layer of aside) {
      if (!Fs.existsSync(layer.directory)) Fs.renameSync(Path.join(asideRoot, layer.key), layer.directory)
    }
    Fs.rmSync(asideRoot, { recursive: true, force: true })
  })
  const before = writeTimes(listLayers(directory))
  yield* runSetups(declaration, "use", directory).pipe(Effect.onError(() => restore))
  const captured = listLayers(directory).filter((layer) => layer.module !== undefined && names.includes(layer.module))
  const problems = captured.flatMap((layer) => {
    const problem = before.get(layer.key) === layer.writtenAt ? undefined : clockProblem(layer, declaration)
    return problem === undefined ? [] : [{ layer, problem }]
  })
  if (problems.length > 0) {
    // A capture whose time disagrees with its source must not be reused; the ones set aside come back.
    for (const { layer } of problems) Fs.rmSync(layer.directory, { recursive: true, force: true })
    yield* restore
    return yield* new CheckFailed({ check: "capture", problems: problems.map(({ problem }) => problem) })
  }
  Fs.rmSync(asideRoot, { recursive: true, force: true })
  const rows = captured.map((layer) => ({
    module: layer.module!,
    chain: layer.chain ?? "?",
    key: layer.key.slice(0, 12),
    status: before.get(layer.key) === layer.writtenAt ? "cached" : "captured"
  }))
  if (options.json) return yield* Console.log(json({ directory, captures: rows }))
  yield* Console.log(
    table(["module", "chain", "key", "status"], rows.map((row) => [row.module, row.chain, row.key, row.status]))
  )
})
