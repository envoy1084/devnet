/**
 * @since 0.0.1
 */

// Effect-free on purpose: `devnet/viem` uses it for its RPC log, and `devnet/effect/Redaction` builds on it, so
// there is one redaction for both entry points.

/**
 * A path segment, query value or header part this long is treated as a credential; shorter parts (`v2`, `rpc`,
 * `1`) would redact ordinary words everywhere else.
 *
 * @internal
 */
export const minimumPartLength = 8

/** @internal */
export const placeholder = "<redacted>"

const urlPattern = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>()[\]{}]+/gi

const isLoopback = (hostname: string) =>
  hostname === "localhost" || hostname === "[::1]" || hostname === "::1" || /^127(?:\.\d{1,3}){3}$/.test(hostname)

/**
 * The secrets of a URL: the whole URL, its user name and password, and every path segment and query value of at least
 * eight characters. A value that is not a URL is a secret as a whole.
 *
 * @internal
 */
export const urlSecrets = (raw: string): Array<string> => {
  const parsed = URL.parse(raw)
  if (parsed === null) return [raw]
  const credentials = [parsed.username, parsed.password].map(decodeURIComponent)
  const segments = parsed.pathname.split("/").map(decodeURIComponent)
  const values = Array.from(parsed.searchParams.values())
  return [raw, ...credentials, ...[...segments, ...values].filter((part) => part.length >= minimumPartLength)]
}

/**
 * The secrets of a header: its value, its `Name: value` line, and every part of the value of at least eight
 * characters, such as the token of `Bearer <token>`.
 *
 * @internal
 */
export const headerSecrets = (name: string, value: string): Array<string> => [
  value,
  `${name}: ${value}`,
  ...value.split(/\s+/).filter((part) => part.length >= minimumPartLength)
]

/**
 * Secrets without empty strings or duplicates, longest first, so a whole URL is replaced before its parts.
 *
 * @internal
 */
export const normalize = (secrets: Iterable<string>): Array<string> =>
  Array.from(new Set(Array.from(secrets).filter((secret) => secret.length > 0))).sort((a, b) =>
    b.length - a.length || (a < b ? -1 : a > b ? 1 : 0)
  )

/**
 * A URL reduced to its scheme, host and port; `"<redacted url>"` for a value that is not a URL.
 *
 * @internal
 */
export const shortUrl = (raw: string): string => {
  const parsed = URL.parse(raw)
  return parsed === null ? "<redacted url>" : `${parsed.protocol}//${parsed.host}`
}

/**
 * Text with every URL that is not local shortened, then every secret (already normalized) replaced.
 *
 * @internal
 */
export const redactText = (secrets: ReadonlyArray<string>, input: string): string => {
  // URLs first: replacing a secret inside a URL would end the URL at the placeholder and glue it to the host.
  const shortened = input.replace(urlPattern, (match) => {
    const parsed = URL.parse(match)
    if (parsed === null || isLoopback(parsed.hostname)) return match
    return `${parsed.protocol}//${parsed.host}`
  })
  return secrets.reduce((acc, secret) => acc.split(secret).join(placeholder), shortened)
}
