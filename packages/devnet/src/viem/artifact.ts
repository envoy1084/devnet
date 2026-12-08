/**
 * Compiled contracts as Foundry and Hardhat write them: one parser for both formats, ABI pinning, and library
 * linking. Pure functions, no file access; `devnet/artifacts` and `Artifact` in `devnet/effect` read the files.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { Abi, Address, Hex } from "viem"
import { formatAbiItem } from "viem/utils"

import { ArtifactInvalidError, UnlinkedBytecodeError } from "./errors.ts"

/**
 * Byte ranges of library placeholders in bytecode, by source file and library name.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type LinkReferences = Readonly<
  Record<string, Readonly<Record<string, ReadonlyArray<{ readonly start: number; readonly length: number }>>>>
>

/**
 * Byte ranges of immutables in runtime code, by AST id.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ImmutableReferences = Readonly<
  Record<string, ReadonlyArray<{ readonly start: number; readonly length: number }>>
>

/**
 * Library addresses by `"File.sol:Library"`, or by bare `"Library"` when only one library has that name.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Libraries = Readonly<Record<string, Address>>

/**
 * A compiled contract: its ABI, creation code (which may hold library placeholders) and, when the artifact has them,
 * runtime code, link and immutable references and names.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Artifact<abi extends Abi = Abi> {
  readonly abi: abi
  readonly bytecode: Hex
  readonly deployedBytecode?: Hex | undefined
  readonly linkReferences?: LinkReferences | undefined
  readonly deployedLinkReferences?: LinkReferences | undefined
  readonly immutableReferences?: ImmutableReferences | undefined
  readonly contractName?: string | undefined
  readonly sourceName?: string | undefined
}

type Json = Readonly<Record<string, unknown>>

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value)

const hexOf = (value: unknown): Hex | undefined => {
  if (typeof value !== "string") return undefined
  const prefixed = value.startsWith("0x") ? value : `0x${value}`
  return /^0x([0-9a-fA-F]|__\$[0-9a-fA-F]{34}\$__)*$/.test(prefixed) ? (prefixed as Hex) : undefined
}

const nonEmpty = <A extends object>(value: A | undefined): A | undefined =>
  value === undefined || Object.keys(value).length === 0 ? undefined : value

// "function set(uint256)", "event Incremented(address,uint256)", "constructor(uint256)": what a pin compares.
const signatures = (abi: Abi) =>
  new Set(
    abi.flatMap((item) =>
      item.type === "constructor"
        ? [`constructor(${item.inputs.map((input) => input.type).join(",")})`]
        : item.type === "function" || item.type === "event" || item.type === "error"
        ? [`${item.type} ${formatAbiItem(item)}`]
        : []
    )
  )

/**
 * Parses a Foundry (`bytecode.object`) or Hardhat (`_format`, `bytecode` string) artifact. With `abi`, the file's ABI
 * must have the same functions, events, errors and constructor (in any order), and the artifact is typed with it.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const parseArtifact = <const abi extends Abi = Abi>(
  json: unknown,
  options?: { readonly abi?: abi | undefined; readonly path?: string | undefined }
): Artifact<abi> => {
  const path = options?.path
  const invalid = (issue: string) => new ArtifactInvalidError({ path, issue })
  if (!isObject(json)) throw invalid("is not a JSON object")
  if (!Array.isArray(json.abi)) throw invalid("has no abi")
  const foundry = isObject(json.bytecode)
  const creation = foundry ? (json.bytecode as Json) : undefined
  const runtime = isObject(json.deployedBytecode) ? (json.deployedBytecode as Json) : undefined
  const bytecode = hexOf(foundry ? creation!.object : json.bytecode)
  if (bytecode === undefined || bytecode === "0x") {
    throw invalid("has no creation bytecode (an interface or abstract contract?)")
  }
  const abi = json.abi as Abi
  if (options?.abi !== undefined) {
    const pinned = signatures(options.abi)
    const actual = signatures(abi)
    const added = [...actual].filter((signature) => !pinned.has(signature))
    const removed = [...pinned].filter((signature) => !actual.has(signature))
    if (added.length > 0 || removed.length > 0) {
      throw invalid(
        `does not match its pinned ABI: ${
          [...added.map((item) => `+${item}`), ...removed.map((item) => `-${item}`)].join(", ")
        }`
      )
    }
  }
  const compilationTarget = isObject(json.metadata) && isObject((json.metadata as Json).settings)
    ? ((json.metadata as Json).settings as Json).compilationTarget
    : undefined
  const [targetSource, targetName] = isObject(compilationTarget)
    ? (Object.entries(compilationTarget)[0] as [string, string] | undefined) ?? []
    : []
  return {
    abi: (options?.abi ?? abi) as abi,
    bytecode,
    deployedBytecode: hexOf(foundry ? runtime?.object : json.deployedBytecode),
    linkReferences: nonEmpty((foundry ? creation!.linkReferences : json.linkReferences) as LinkReferences | undefined),
    deployedLinkReferences: nonEmpty(
      (foundry ? runtime?.linkReferences : json.deployedLinkReferences) as LinkReferences | undefined
    ),
    immutableReferences: nonEmpty(
      (foundry ? runtime?.immutableReferences : json.immutableReferences) as ImmutableReferences | undefined
    ),
    contractName: typeof json.contractName === "string" ? json.contractName : targetName,
    sourceName: typeof json.sourceName === "string" ? json.sourceName : targetSource
  }
}

/**
 * Whether bytecode has no library placeholders left.
 *
 * **Example** (A placeholder is 40 characters between `__$` and `$__`)
 *
 * ```ts import.meta.vitest
 * import { isLinked } from "devnet/viem"
 *
 * isLinked("0x6080") // => true
 * isLinked(`0x73__$${"ab".repeat(17)}$__63`) // => false
 * ```
 *
 * @stability unstable
 * @category utils
 * @since 0.0.1
 */
export const isLinked = (bytecode: Hex): boolean => !bytecode.includes("__$")

/**
 * Writes library addresses over their placeholders. A library is named `"File.sol:Library"` (the file may be given
 * by its end, such as `"Linked.sol"` for `"project/contracts/Linked.sol"`) or by its bare name when only one library
 * has it; a placeholder left unfilled throws `UnlinkedBytecodeError` naming every missing library.
 *
 * **Example** (Linking one library)
 *
 * ```ts import.meta.vitest
 * import { linkBytecode } from "devnet/viem"
 *
 * const bytecode = `0x73__$${"ab".repeat(17)}$__63` as const
 * const linked = linkBytecode(bytecode, { "Linked.sol": { MathLib: [{ start: 1, length: 20 }] } }, {
 *   MathLib: "0x00000000000000000000000000000000000000aa"
 * })
 * linked // => "0x7300000000000000000000000000000000000000aa63"
 * ```
 *
 * @stability unstable
 * @category utils
 * @since 0.0.1
 */
export const linkBytecode = (bytecode: Hex, references: LinkReferences | undefined, libraries?: Libraries): Hex => {
  if (references === undefined) return bytecode
  const entries = Object.entries(references).flatMap(([source, byName]) =>
    Object.entries(byName).map(([name, ranges]) => ({ source, name, ranges }))
  )
  const missing: Array<string> = []
  const ambiguous: Array<string> = []
  let code = bytecode.slice(2)
  for (const { name, ranges, source } of entries) {
    const qualified = Object.entries(libraries ?? {}).find(([key]) => {
      const colon = key.lastIndexOf(":")
      return colon !== -1 && key.slice(colon + 1) === name && source.endsWith(key.slice(0, colon))
    })
    const bare = libraries?.[name]
    if (qualified === undefined && bare !== undefined && entries.filter((entry) => entry.name === name).length > 1) {
      ambiguous.push(name)
      continue
    }
    const address = qualified?.[1] ?? bare
    if (address === undefined) {
      missing.push(`${source}:${name}`)
      continue
    }
    for (const { length, start } of ranges) {
      code = `${code.slice(0, start * 2)}${address.slice(2).toLowerCase().padStart(length * 2, "0")}${
        code.slice((start + length) * 2)
      }`
    }
  }
  if (missing.length > 0 || ambiguous.length > 0) throw new UnlinkedBytecodeError({ missing, ambiguous })
  return `0x${code}`
}
