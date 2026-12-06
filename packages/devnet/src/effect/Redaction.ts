/**
 * Secrets to keep out of logs, errors and test output.
 *
 * Fork URLs and request headers carry API keys (`https://eth-mainnet.g.alchemy.com/v2/<key>`), and anvil
 * prints its fork URL in its banner and its errors. A `Redaction` collects those secrets once, from whoever
 * knows them, and turns any text into safe text: every secret becomes `<redacted>` and every URL that is not
 * local loses its path, query and credentials. Logs apply it before a line is stored, so a secret is never
 * retained, streamed or attached to a failing test.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Arr from "effect/Array"
import { dual } from "effect/Function"
import * as Inspectable from "effect/Inspectable"
import * as Order from "effect/Order"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as Redacted from "effect/Redacted"
import * as Str from "effect/String"

const TypeId = "~devnet/effect/Redaction"

/**
 * A set of secrets, applied longest first, that `text` replaces in any string.
 *
 * @see {@link make} for building one from secrets
 * @see {@link text} for applying it
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Redaction extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: typeof TypeId
  /**
   * The secrets, longest first. Never printed by `toJSON`, `toString` or inspection.
   */
  readonly secrets: ReadonlyArray<string>
}

/**
 * Checks whether a value is a `Redaction`.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isRedaction = (u: unknown): u is Redaction => Predicate.hasProperty(u, TypeId)

const Proto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  toJSON(this: Redaction) {
    return { _id: "Redaction", secrets: this.secrets.length }
  }
}

const longestFirst: Order.Order<string> = Order.combine(
  Order.flip(Order.mapInput(Order.Number, (secret: string) => secret.length)),
  Order.String
)

const reveal = (secret: string | Redacted.Redacted<string>): string =>
  Redacted.isRedacted(secret) ? Redacted.value(secret) : secret

/**
 * Creates a `Redaction` from secrets, given as strings or `Redacted` strings.
 *
 * **Details**
 *
 * Empty strings and duplicates are dropped, and the secrets are ordered longest first, so that a whole URL is
 * replaced before any of its parts.
 *
 * **Example** (Redacting a token)
 *
 * ```ts import.meta.vitest
 * import { Redacted } from "effect"
 * import { Redaction } from "devnet/effect"
 *
 * const redaction = Redaction.make([Redacted.make("s3cr3t-token")])
 * Redaction.text(redaction, "Authorization: Bearer s3cr3t-token") // => "Authorization: Bearer <redacted>"
 * ```
 *
 * @see {@link fromUrl} for the secrets of a URL
 * @see {@link fromHeaders} for the secrets of request headers
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const make = (secrets: Iterable<string | Redacted.Redacted<string>>): Redaction => {
  const unique = Arr.dedupe(Arr.filter(Arr.map(Arr.fromIterable(secrets), reveal), Str.isNonEmpty))
  const self = Object.create(Proto)
  self.secrets = Arr.sort(unique, longestFirst)
  return self
}

/**
 * A `Redaction` without secrets; `text` still shortens URLs that are not local.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const empty: Redaction = make([])

/**
 * Combines the secrets of two redactions.
 *
 * @stability unstable
 * @category combinators
 * @since 0.0.1
 */
export const combine: {
  (that: Redaction): (self: Redaction) => Redaction
  (self: Redaction, that: Redaction): Redaction
} = dual(2, (self: Redaction, that: Redaction): Redaction => make([...self.secrets, ...that.secrets]))

// A path segment or query value this long is treated as a credential; shorter parts (`v2`, `rpc`, `1`) would
// redact ordinary words everywhere else in the text.
const minimumPartLength = 8

/**
 * Creates a `Redaction` from the secrets of a URL: the whole URL, its user name and password, every path segment
 * and every query value of at least eight characters.
 *
 * **When to use**
 *
 * Use with the URL of a fork or remote RPC endpoint, whose path or query usually holds an API key.
 *
 * **Example** (Redacting a fork URL from a log line)
 *
 * ```ts import.meta.vitest
 * import { Redaction } from "devnet/effect"
 *
 * const redaction = Redaction.fromUrl("https://eth-mainnet.g.alchemy.com/v2/abcdef0123456789")
 * Redaction.text(redaction, "fork key abcdef0123456789 rejected") // => "fork key <redacted> rejected"
 * ```
 *
 * @see {@link url} for printing the URL itself
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const fromUrl = (input: string | Redacted.Redacted<string>): Redaction => {
  const raw = reveal(input)
  const parsed = URL.parse(raw)
  if (parsed === null) return make([raw])

  const credentials = [parsed.username, parsed.password].map(decodeURIComponent)
  const segments = parsed.pathname.split("/").map(decodeURIComponent)
  const values = Array.from(parsed.searchParams.values())
  const parts = [...segments, ...values].filter((part) => part.length >= minimumPartLength)
  return make([raw, ...credentials, ...parts])
}

/**
 * Creates a `Redaction` from request headers: every value, every `Name: value` line, and every part of a value of
 * at least eight characters, such as the token of `Bearer <token>`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const fromHeaders = (headers: Readonly<Record<string, string | Redacted.Redacted<string>>>): Redaction =>
  make(
    Object.entries(headers).flatMap(([name, value]) => {
      const raw = reveal(value)
      // `Bearer <token>`: the token alone can appear in output too.
      const parts = raw.split(/\s+/).filter((part) => part.length >= minimumPartLength)
      return [raw, `${name}: ${raw}`, ...parts]
    })
  )

const placeholder = "<redacted>"

const urlPattern = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>()[\]{}]+/gi

const isLoopback = (hostname: string) =>
  hostname === "localhost" || hostname === "[::1]" || hostname === "::1" || /^127(?:\.\d{1,3}){3}$/.test(hostname)

/**
 * Returns a URL reduced to its scheme, host and port, for printing in messages and errors.
 *
 * **Details**
 *
 * The path, query, fragment and credentials are dropped, whatever the host. A value that is not a URL becomes
 * `"<redacted url>"`, since it may be a secret itself.
 *
 * **Example** (Printing a fork URL)
 *
 * ```ts import.meta.vitest
 * import { Redaction } from "devnet/effect"
 *
 * Redaction.url("https://user:pass@eth-mainnet.g.alchemy.com/v2/KEY?x=1") // => "https://eth-mainnet.g.alchemy.com"
 * Redaction.url("not a url") // => "<redacted url>"
 * ```
 *
 * @stability unstable
 * @category utilities
 * @since 0.0.1
 */
export const url = (input: string | Redacted.Redacted<string>): string => {
  const parsed = URL.parse(reveal(input))
  return parsed === null ? "<redacted url>" : `${parsed.protocol}//${parsed.host}`
}

/**
 * Returns text with every secret replaced by `<redacted>` and every URL that is not local reduced to its scheme,
 * host and port.
 *
 * **Details**
 *
 * URLs are shortened first, then secrets are replaced, longest first. URLs on `localhost`, `127.0.0.0/8` and `::1`
 * are kept whole, apart from their secrets: they are the devnet's own endpoints and are useful to read.
 *
 * **Gotchas**
 *
 * A URL is recognised by its `scheme://`; a bare `host/path/key` is only redacted when the key is one of the
 * secrets.
 *
 * **Example** (Making a log line safe)
 *
 * ```ts import.meta.vitest
 * import { Redaction } from "devnet/effect"
 *
 * const line = "fork https://rpc.example.com/v3/KEY0123456789 via http://127.0.0.1:8545/health"
 * Redaction.text(Redaction.empty, line) // => "fork https://rpc.example.com via http://127.0.0.1:8545/health"
 * ```
 *
 * @stability unstable
 * @category utilities
 * @since 0.0.1
 */
export const text: {
  (input: string): (self: Redaction) => string
  (self: Redaction, input: string): string
} = dual(2, (self: Redaction, input: string): string => {
  // URLs first: replacing a secret inside a URL would end the URL at "<redacted>" and keep the placeholder glued to
  // the host.
  const shortened = input.replace(urlPattern, (match) => {
    const parsed = URL.parse(match)
    if (parsed === null || isLoopback(parsed.hostname)) return match
    return `${parsed.protocol}//${parsed.host}`
  })

  return self.secrets.reduce((acc, secret) => acc.split(secret).join(placeholder), shortened)
})
