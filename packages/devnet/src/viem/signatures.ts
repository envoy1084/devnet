/**
 * Looking up unknown selectors in a public signature database: opt-in (decoding is offline unless one is passed),
 * batched, and cached, positive and negative results alike.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { Hex } from "viem"

/**
 * Text signatures (`"InsufficientBalance()"`) for selectors; a selector with none maps to an empty list.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SignatureLookup {
  readonly lookup: (selectors: ReadonlyArray<Hex>) => Promise<ReadonlyMap<Hex, ReadonlyArray<string>>>
}

/**
 * Where looked-up signatures are kept between lookups.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface SignatureCache {
  readonly get: (selector: Hex) => Promise<ReadonlyArray<string> | undefined>
  readonly set: (selector: Hex, signatures: ReadonlyArray<string>) => Promise<void>
}

/**
 * Sourcify's signature database, the default endpoint of `signatureLookup`.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const sourcifySignatureEndpoint = "https://api.4byte.sourcify.dev/signature-database/v1/lookup"

/**
 * A cache in memory, for one process.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const memorySignatureCache = (): SignatureCache => {
  const entries = new Map<string, ReadonlyArray<string>>()
  return {
    get: async (selector) => entries.get(selector.toLowerCase()),
    set: async (selector, signatures) => {
      entries.set(selector.toLowerCase(), signatures)
    }
  }
}

interface Response {
  readonly ok?: boolean
  readonly result?: {
    readonly function?: Readonly<Record<string, ReadonlyArray<{ readonly name: string }> | null>>
  }
}

/**
 * A lookup against a 4byte-style database (Sourcify's by default): cached selectors are answered from `cache`, the
 * rest in one GET. Errors share the function selector namespace, so they are looked up as functions.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const signatureLookup = (options?: {
  readonly endpoint?: string | undefined
  readonly cache?: SignatureCache | undefined
  readonly fetch?: typeof globalThis.fetch | undefined
}): SignatureLookup => {
  const endpoint = options?.endpoint ?? sourcifySignatureEndpoint
  const cache = options?.cache ?? memorySignatureCache()
  const fetchFn = options?.fetch ?? globalThis.fetch
  return {
    lookup: async (selectors) => {
      const found = new Map<Hex, ReadonlyArray<string>>()
      const missing: Array<Hex> = []
      for (const selector of new Set(selectors.map((selector) => selector.toLowerCase() as Hex))) {
        const cached = await cache.get(selector)
        if (cached === undefined) missing.push(selector)
        else found.set(selector, cached)
      }
      if (missing.length === 0) return found
      const url = new URL(endpoint)
      url.searchParams.set("function", missing.join(","))
      url.searchParams.set("filter", "true")
      const response = await fetchFn(url)
      if (!response.ok) throw new Error(`signature lookup: ${url.origin} answered ${response.status}`)
      const body = (await response.json()) as Response
      for (const selector of missing) {
        const names = (body.result?.function?.[selector] ?? []).map((entry) => entry.name)
        await cache.set(selector, names)
        found.set(selector, names)
      }
      return found
    }
  }
}
