/**
 * Foundry and Hardhat artifacts: where they live and what they hold.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import type { Abi, Hex } from "viem"

import * as DevnetError from "../DevnetError.ts"
import type { Artifact } from "./setupContextTypes.ts"

const invalid = (path: string, contract: string, description: string, cause?: unknown) =>
  new DevnetError.DevnetError({
    module: "SetupModule",
    method: "artifact",
    reason: new DevnetError.ArtifactInvalid({ path, contract, description, cause })
  })

const isHex = (value: unknown): value is Hex => typeof value === "string" && /^0x[0-9a-fA-F]*$/.test(value)

const hasLinks = (links: unknown) => typeof links === "object" && links !== null && Object.keys(links).length > 0

/**
 * Reads an artifact's ABI and creation bytecode from its JSON: Foundry's `bytecode.object` or Hardhat's
 * `bytecode` string. Artifacts that need libraries linked are refused.
 *
 * @internal
 */
export const parse = (path: string, contract: string, text: string): Effect.Effect<Artifact, DevnetError.DevnetError> =>
  Effect.gen(function*() {
    const json = yield* Effect.try({
      try: () => JSON.parse(text) as Record<string, unknown>,
      catch: (cause) => invalid(path, contract, "is not JSON", cause)
    })
    if (!Array.isArray(json.abi)) return yield* invalid(path, contract, "has no abi")
    const bytecode = json.bytecode as unknown
    const object = typeof bytecode === "object" && bytecode !== null
      ? (bytecode as { readonly object?: unknown }).object
      : bytecode
    const links = typeof bytecode === "object" && bytecode !== null
      ? (bytecode as { readonly linkReferences?: unknown }).linkReferences
      : json.linkReferences
    if (hasLinks(links)) return yield* invalid(path, contract, "needs libraries linked, which devnet does not do yet")
    if (!isHex(object) || object.length <= 2) {
      return yield* invalid(path, contract, "has no creation bytecode (an interface or abstract contract?)")
    }
    return { abi: json.abi as Abi, bytecode: object }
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
