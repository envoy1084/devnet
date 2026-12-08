import * as Anvil from "devnet/effect/Anvil"
import * as Backend from "devnet/effect/Backend"
import type * as Binary from "devnet/effect/Binary"
import * as Family from "devnet/effect/Family"
import { fromHelp } from "devnet/effect/internal/anvilCapabilities"
import * as Source from "devnet/effect/Source"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import * as SemVer from "effect/SemVer"
import * as fs from "node:fs"
import * as path from "node:path"

import { type LiveServices, liveServices } from "./processes.test-utils.ts"

const help = fs.readFileSync(path.join(import.meta.dirname, "fixtures", "anvil-1.10.1-markdown-help.md"), "utf8")

// The pure argv tests need a binary's identity only; the live tests resolve the real one.
const binary = {
  name: "anvil",
  path: "/opt/foundry/bin/anvil",
  version: Result.getOrThrow(SemVer.parse("1.10.1")),
  versionText: "anvil Version: 1.10.1",
  commit: "7c15a1dd0ca75f2b4d6d7961ac55aacbe5cf6378",
  source: "path",
  identity: "/opt/foundry/bin/anvil:0:0"
} as unknown as Binary.Resolved

/** The capabilities of a release build of anvil 1.10.1, from its captured help. */
export const releaseCapabilities: Anvil.Capabilities = Result.getOrThrow(fromHelp(binary, help))

/** A source build of anvil 1.10.1: without the base and monad features. */
export const sourceBuildCapabilities: Anvil.Capabilities = {
  ...releaseCapabilities,
  flags: new Set(
    [...releaseCapabilities.flags].filter((flag) => flag !== "--base-activation-admin" && flag !== "--monad")
  ),
  networks: new Set(["ethereum", "optimism", "tempo"])
}

/** A config for a fresh Ethereum chain, with `overrides` on top. */
export const config = (overrides: Partial<Anvil.Config> = {}): Anvil.Config => ({
  chain: "l1",
  family: Family.ethereum,
  hardfork: "mainnet",
  chainId: 31337,
  source: Source.empty(),
  options: {},
  timestampInterval: 12,
  directory: "/tmp/devnet/l1",
  ...overrides
})

/** Services for tests that start real anvil through `Anvil.start`. */
export const anvilServices: Layer.Layer<Backend.Backend | LiveServices> = Layer.provideMerge(
  Backend.layerProcess,
  liveServices
)

/** Starts a real anvil for the current scope, in a fresh temporary directory, with `overrides` on the config. */
export const startAnvil = Effect.fnUntraced(function*(overrides: Partial<Anvil.Config> = {}) {
  const fs = yield* FileSystem.FileSystem
  const directory = yield* fs.makeTempDirectoryScoped()
  return yield* Anvil.start(config({ directory: `${directory}/${overrides.chain ?? "l1"}`, ...overrides }))
})
