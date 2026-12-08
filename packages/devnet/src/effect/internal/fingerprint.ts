/**
 * @since 0.0.1
 */
import * as Redacted from "effect/Redacted"
import { createHash } from "node:crypto"

import * as Redaction from "../Redaction.ts"
import type * as Source from "../Source.ts"
import type { ChainConfig, ChainRecord } from "./chainConfig.ts"
import type { AnyModule } from "./moduleTypes.ts"
import { resolveChainIds } from "./names.ts"
import { runtimeOf } from "./setupModule.ts"

const scheme = /^[a-z][a-z0-9+.-]*:\/\//i

/**
 * A JSON value with sorted keys: `Redacted` values become `"<redacted>"`, URLs keep only their scheme and host,
 * bigints become decimal strings, and functions and `undefined` are dropped. Equal declarations give equal text,
 * and no secret reaches it.
 *
 * @internal
 */
export const canonicalValue = (value: unknown): unknown => {
  if (Redacted.isRedacted(value)) return "<redacted>"
  if (typeof value === "bigint") return value.toString()
  if (typeof value === "string") return scheme.test(value) ? Redaction.url(value) : value
  if (typeof value !== "object" || value === null) return value
  if (Array.isArray(value)) return value.map(canonicalValue)
  const entries = Object.entries(value)
    .filter(([, field]) => field !== undefined && typeof field !== "function")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, field]) => [key, canonicalValue(field)] as const)
  return Object.fromEntries(entries)
}

const canonicalSource = (source: Source.Source): unknown => {
  switch (source._tag) {
    case "Empty":
      return { _tag: "Empty", timestamp: source.timestamp, number: source.number }
    case "Genesis":
      return { _tag: "Genesis", genesis: source.genesis }
    case "State":
      return { _tag: "State", path: source.path, persist: source.persist }
    case "Fork":
      // The upstream is identified by what it serves, never by its URL or headers, which carry API keys.
      return {
        _tag: "Fork",
        chainId: source.chainId,
        blockNumber: source.blockNumber,
        transactionHash: source.transactionHash,
        state: source.state === undefined ? undefined : canonicalSource(source.state)
      }
  }
}

/**
 * What decides a chain's state, before any module runs: family, chain id, hardfork, clock, source (a fork by its
 * chain id and block, never its URL) and anvil's options.
 *
 * @internal
 */
export const canonicalChain = (chain: ChainConfig, chainId: number | undefined) => ({
  family: chain.family,
  chainId,
  parent: chain.parent,
  hardfork: chain.hardfork,
  timestampInterval: chain.timestampInterval,
  source: canonicalSource(chain.source),
  anvil: chain.anvil,
  viemChain: chain.viemChain.id
})

const canonicalModule = (module: AnyModule): unknown => ({
  name: module.name,
  identifier: module.identifier,
  kind: module._tag,
  chains: module.chains,
  // A setup module's options in their encoded form: what its cache key hashes.
  ...(module._tag === "SetupModule"
    ? { version: module.version, options: runtimeOf(module).encodedOptions }
    : { options: module.options })
})

/**
 * The canonical JSON of a declaration, which `fingerprint` hashes.
 *
 * @internal
 */
export const canonicalJson = (declaration: {
  readonly identifier: string
  readonly chains: ChainRecord
  readonly modules: ReadonlyArray<AnyModule>
}): string => {
  const ids = resolveChainIds(declaration.chains)
  return JSON.stringify(canonicalValue({
    format: 1,
    identifier: declaration.identifier,
    chains: Object.entries(declaration.chains).map(([name, chain]) => ({ name, ...canonicalChain(chain, ids[name]) })),
    modules: declaration.modules.map(canonicalModule)
  }))
}

/**
 * The SHA-256 of a declaration's canonical JSON, in hex.
 *
 * @internal
 */
export const fingerprint = (declaration: Parameters<typeof canonicalJson>[0]): string =>
  createHash("sha256").update(canonicalJson(declaration)).digest("hex")
