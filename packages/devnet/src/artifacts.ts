/**
 * Loading Foundry and Hardhat artifacts from disk, behind Promises (Node). The parser is `parseArtifact` from
 * `devnet/viem`; `Artifact` in `devnet/effect` loads the same files as effects.
 *
 * **Example** (A Foundry artifact with its ABI pinned)
 *
 * ```ts
 * import { loadFoundryArtifact } from "devnet/artifacts"
 * import { counterAbi } from "./abis"
 *
 * const counter = await loadFoundryArtifact({ out: "out", contract: "Counter.sol:Counter" }, { abi: counterAbi })
 * ```
 *
 * @stability unstable
 * @since 0.0.1
 */
import { readdir, readFile } from "node:fs/promises"
import * as Path from "node:path"
import type { Abi } from "viem"

import { type Artifact, parseArtifact } from "./viem/artifact.ts"
import { ArtifactInvalidError } from "./viem/errors.ts"

/**
 * A Foundry artifact: the path of its JSON file, or its `out` directory and `"File.sol:Contract"`, with the
 * compiler version when forge wrote one file per version (`Contract.0.8.30.json`).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type FoundryRef =
  | string
  | {
    readonly out: string
    readonly contract: `${string}.sol:${string}`
    readonly solc?: string | undefined
  }

/**
 * A Hardhat artifact: the path of its JSON file, or its `artifacts` directory and `"File.sol:Contract"` (or
 * `"contracts/path/File.sol:Contract"`).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type HardhatRef = string | { readonly artifacts: string; readonly contract: `${string}.sol:${string}` }

const split = (contract: string) => {
  const colon = contract.lastIndexOf(":")
  return { source: contract.slice(0, colon), name: contract.slice(colon + 1) }
}

const exists = (path: string) => readFile(path).then(() => true, () => false)

const read = async <const abi extends Abi>(path: string, abi: abi | undefined): Promise<Artifact<abi>> => {
  const text = await readFile(path, "utf8").catch((cause: Error) => {
    throw new ArtifactInvalidError({ path, issue: "cannot be read", cause })
  })
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch (cause) {
    throw new ArtifactInvalidError({ path, issue: "is not JSON", cause: cause as Error })
  }
  return parseArtifact(json, { abi, path })
}

const foundryPath = async (ref: FoundryRef): Promise<string> => {
  if (typeof ref === "string") return ref
  const { name, source } = split(ref.contract)
  const directory = Path.join(ref.out, Path.basename(source))
  if (ref.solc !== undefined) return Path.join(directory, `${name}.${ref.solc}.json`)
  const single = Path.join(directory, `${name}.json`)
  if (await exists(single)) return single
  const versions = (await readdir(directory).catch(() => [] as Array<string>))
    .filter((file) => file.startsWith(`${name}.`) && file.endsWith(".json"))
  if (versions.length === 0) throw new ArtifactInvalidError({ path: single, issue: "does not exist" })
  if (versions.length > 1) {
    throw new ArtifactInvalidError({
      path: directory,
      issue: `has ${versions.join(", ")}: pass solc to pick one`
    })
  }
  return Path.join(directory, versions[0]!)
}

const hardhatPaths = (ref: HardhatRef): ReadonlyArray<string> => {
  if (typeof ref === "string") return [ref]
  const { name, source } = split(ref.contract)
  return source.includes("/")
    ? [Path.join(ref.artifacts, source, `${name}.json`)]
    : [Path.join(ref.artifacts, "contracts", source, `${name}.json`), Path.join(ref.artifacts, source, `${name}.json`)]
}

/**
 * Loads a Foundry artifact. With `abi`, the file's ABI must match it (in any order) and the artifact is typed with
 * it; otherwise `ArtifactInvalidError` lists what was added and removed.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const loadFoundryArtifact = async <const abi extends Abi = Abi>(
  ref: FoundryRef,
  options?: { readonly abi?: abi | undefined }
): Promise<Artifact<abi>> => read(await foundryPath(ref), options?.abi)

/**
 * Loads a Hardhat artifact (`hh3-artifact-1` or `hh-sol-artifact-1`), from `<artifacts>/contracts/<File>.sol/` or
 * `<artifacts>/<File>.sol/`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const loadHardhatArtifact = async <const abi extends Abi = Abi>(
  ref: HardhatRef,
  options?: { readonly abi?: abi | undefined }
): Promise<Artifact<abi>> => {
  const candidates = hardhatPaths(ref)
  for (const path of candidates) {
    if (await exists(path)) return read(path, options?.abi)
  }
  throw new ArtifactInvalidError({ path: candidates[0], issue: "does not exist" })
}
