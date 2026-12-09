/**
 * `devnet up`: starts a declaration for apps and manual testing, writes its manifest and `.env` once every chain and
 * module is ready, and runs until interrupted; both files are removed when it stops.
 *
 * @since 0.0.1
 */
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Fs from "node:fs"
import * as Path from "node:path"

import type * as Devnet from "../../effect/Devnet.ts"
import type * as Relayer from "../../effect/Relayer.ts"
import { loadDeclaration } from "./declaration.ts"
import { envFile } from "./envFile.ts"
import { invalidConfig } from "./errors.ts"
import { json, table } from "./report.ts"
import { startDeclaration } from "./start.ts"

/**
 * The options of `devnet up`.
 *
 * @internal
 */
export interface UpOptions {
  readonly config: string | undefined
  readonly exportName: string
  readonly manifest: string
  readonly envFile: string
  readonly envPrefix: string
  readonly relayer: "manual" | "auto" | undefined
  readonly json: boolean
}

// A manifest whose first chain answers belongs to a devnet that is still running.
const isLive = async (file: string): Promise<boolean> => {
  try {
    const manifest = JSON.parse(Fs.readFileSync(file, "utf8")) as Devnet.Manifest
    const chain = Object.values(manifest.chains)[0]
    if (chain === undefined) return false
    const response = await fetch(chain.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
      signal: AbortSignal.timeout(1000)
    })
    return response.ok
  } catch {
    return false
  }
}

const claimManifest = Effect.fnUntraced(function*(file: string) {
  if (!Fs.existsSync(file)) return
  if (yield* Effect.promise(() => isLive(file))) {
    return yield* invalidConfig(
      "up",
      file,
      "belongs to a devnet that is still running; stop it, or pass another --manifest"
    )
  }
  // Left behind by a devnet that was killed: its processes are gone (`devnet sweep` removes any that are not).
  Fs.rmSync(file, { force: true })
})

// An env file a killed `devnet up` left behind (it starts with the header `envFile` writes) is replaced; any other
// file at that path is the user's, and is never touched.
const claimEnvFile = Effect.fnUntraced(function*(file: string) {
  if (!Fs.existsSync(file)) return
  if (Fs.readFileSync(file, "utf8").startsWith("# Written by `devnet up`")) return Fs.rmSync(file, { force: true })
  return yield* invalidConfig("up", file, "already exists and was not written by devnet up; pass another --env-path")
})

// Written under a temporary name, then linked into place: readers never see a partial file, and a second `up` that
// raced past the check fails on the link instead of overwriting.
const publish = (file: string, contents: string, exclusive: boolean) =>
  Effect.try({
    try: () => {
      Fs.mkdirSync(Path.dirname(file), { recursive: true })
      const temporary = `${file}.${process.pid}.tmp`
      Fs.writeFileSync(temporary, contents, { mode: 0o600 })
      try {
        if (exclusive) Fs.linkSync(temporary, file)
        else Fs.renameSync(temporary, file)
      } finally {
        Fs.rmSync(temporary, { force: true })
      }
    },
    catch: (error) => invalidConfig("up", file, `could not be written: ${(error as Error).message}`)
  })

const summary = (manifest: Devnet.Manifest) =>
  table(
    ["chain", "family", "hardfork", "chain id", "rpc url"],
    Object.entries(manifest.chains).map(([name, chain]) => [
      name,
      chain.family,
      chain.hardfork,
      String(chain.chainId),
      chain.rpcUrl
    ])
  )

/**
 * Runs `devnet up` until the process is interrupted.
 *
 * @internal
 */
export const up = Effect.fnUntraced(function*(options: UpOptions) {
  const { declaration, path } = yield* loadDeclaration("up", options)
  const manifestFile = Path.resolve(options.manifest)
  const envPath = Path.resolve(options.envFile)
  yield* claimManifest(manifestFile)
  yield* claimEnvFile(envPath)
  yield* Console.error(`devnet: starting "${declaration.identifier}" from ${path}`)
  const handle = yield* startDeclaration(declaration)
  const relayer = (handle as { readonly relayer?: Relayer.Service }).relayer
  if (relayer !== undefined) yield* relayer.setMode(options.relayer ?? "auto")
  const manifest = yield* handle.manifest
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      Fs.rmSync(manifestFile, { force: true })
      Fs.rmSync(envPath, { force: true })
    })
  )
  yield* publish(manifestFile, json(manifest) + "\n", true)
  // Exclusive too: `--env-path .env` must never replace (and then delete) a file of the user's.
  yield* publish(envPath, envFile(manifest, options.envPrefix), true)
  if (options.json) yield* Console.log(json(manifest))
  else {
    yield* Console.log(summary(manifest))
    yield* Console.log(`\nmanifest  ${manifestFile}\nenv file  ${envPath}\n\nPress Ctrl-C to stop.`)
  }
  return yield* Effect.never
}, Effect.scoped)
