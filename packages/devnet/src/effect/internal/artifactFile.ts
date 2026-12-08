/**
 * Foundry and Hardhat artifacts: where they live and what they hold.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"

import { isLinked, parseArtifact } from "../../viem/artifact.ts"
import type { ArtifactInvalidError } from "../../viem/errors.ts"
import * as DevnetError from "../DevnetError.ts"
import type { Artifact } from "./setupContextTypes.ts"

const invalid = (path: string, contract: string, description: string, cause?: unknown) =>
  new DevnetError.DevnetError({
    module: "SetupModule",
    method: "artifact",
    reason: new DevnetError.ArtifactInvalid({ path, contract, description, cause })
  })

/**
 * Reads an artifact's ABI and creation bytecode from its JSON, Foundry's or Hardhat's. Artifacts that need libraries
 * linked are refused: setup deploys have no libraries to link.
 *
 * @internal
 */
export const parse = (path: string, contract: string, text: string): Effect.Effect<Artifact, DevnetError.DevnetError> =>
  Effect.gen(function*() {
    const json = yield* Effect.try({
      try: () => JSON.parse(text) as unknown,
      catch: (cause) => invalid(path, contract, "is not JSON", cause)
    })
    const artifact = yield* Effect.try({
      try: () => parseArtifact(json, { path }),
      catch: (cause) => invalid(path, contract, (cause as ArtifactInvalidError).issue, cause)
    })
    if (!isLinked(artifact.bytecode)) {
      return yield* invalid(path, contract, "needs libraries linked; deploy it with deployArtifact and libraries")
    }
    return { abi: artifact.abi, bytecode: artifact.bytecode }
  })

const splitContract = (contract: string) => {
  const colon = contract.lastIndexOf(":")
  return colon === -1
    ? { source: undefined, name: contract }
    : { source: contract.slice(0, colon), name: contract.slice(colon + 1) }
}

/**
 * The path of a Foundry artifact: `<out>/<File>.sol/<Contract>.json`, for `"Contract"` (in `Contract.sol`) or
 * `"path/File.sol:Contract"`.
 *
 * @internal
 */
export const foundryPath = Effect.fnUntraced(function*(out: string, contract: string) {
  const path = yield* Path.Path
  const { name, source } = splitContract(contract)
  return path.join(out, source === undefined ? `${name}.sol` : path.basename(source), `${name}.json`)
})

/**
 * The path of a Hardhat artifact: `<artifacts>/<source>/<Contract>.json` for `"path/File.sol:Contract"`, or the one
 * `<Contract>.json` under `artifacts` for a bare name.
 *
 * @internal
 */
export const hardhatPath = Effect.fnUntraced(function*(artifacts: string, contract: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { name, source } = splitContract(contract)
  if (source !== undefined) return path.join(artifacts, source, `${name}.json`)
  const entries = yield* fs.readDirectory(artifacts, { recursive: true }).pipe(
    Effect.mapError((cause) => invalid(artifacts, contract, "cannot be listed", cause))
  )
  const matches = entries.filter((entry) =>
    path.basename(entry) === `${name}.json` && !entry.split(path.sep).includes("build-info")
  )
  if (matches.length === 0) return yield* invalid(artifacts, contract, `has no ${name}.json`)
  if (matches.length > 1) {
    return yield* invalid(
      artifacts,
      contract,
      `has ${matches.length} ${name}.json files; name it as "File.sol:${name}"`
    )
  }
  return path.join(artifacts, matches[0]!)
})
