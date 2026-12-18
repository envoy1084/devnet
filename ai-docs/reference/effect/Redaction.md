# devnet/effect/Redaction

Secrets to keep out of logs, errors and test output.

Fork URLs and request headers carry API keys (`https://eth-mainnet.g.alchemy.com/v2/<key>`), and anvil
prints its fork URL in its banner and its errors. A `Redaction` collects those secrets once, from whoever
knows them, and turns any text into safe text: every secret becomes `<redacted>` and every URL that is not
local loses its path, query and credentials. Logs apply it before a line is stored, so a secret is never
retained, streamed or attached to a failing test.

```ts
import { Redaction } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Combinators](#combinators) · [Constructors](#constructors) · [Guards](#guards) · [Models](#models) · [Utils](#utils)

## Combinators

### combine

Since 0.0.1. Stability: unstable.

Combines the secrets of two redactions.

```ts
declare function combine(that: Redaction): (self: Redaction) => Redaction
declare function combine(self: Redaction, that: Redaction): Redaction
```

## Constructors

### empty

Since 0.0.1. Stability: unstable.

A `Redaction` without secrets; `text` still shortens URLs that are not local.

```ts
declare const empty: Redaction
```

### fromHeaders

Since 0.0.1. Stability: unstable.

Creates a `Redaction` from request headers: every value, every `Name: value` line, and every part of a value of
at least eight characters, such as the token of `Bearer <token>`.

```ts
declare function fromHeaders(headers: Readonly<Record<string, string | Redacted.Redacted<string>>>): Redaction
```

### fromUrl

Since 0.0.1. Stability: unstable.

Creates a `Redaction` from the secrets of a URL: the whole URL, its user name and password, every path segment
and every query value of at least eight characters.

**When to use**

Use with the URL of a fork or remote RPC endpoint, whose path or query usually holds an API key.

```ts
declare function fromUrl(input: string | Redacted.Redacted<string>): Redaction
```

**Example** (Redacting a fork URL from a log line)

```ts
import { Redaction } from "devnet/effect"

const redaction = Redaction.fromUrl("https://eth-mainnet.g.alchemy.com/v2/abcdef0123456789")
Redaction.text(redaction, "fork key abcdef0123456789 rejected") // => "fork key <redacted> rejected"
```

**See also**

- [`url`](Redaction.md#url) for printing the URL itself

### make

Since 0.0.1. Stability: unstable.

Creates a `Redaction` from secrets, given as strings or `Redacted` strings.

**Details**

Empty strings and duplicates are dropped, and the secrets are ordered longest first, so that a whole URL is
replaced before any of its parts.

```ts
declare function make(secrets: Iterable<string | Redacted.Redacted<string>>): Redaction
```

**Example** (Redacting a token)

```ts
import { Redaction } from "devnet/effect"
import { Redacted } from "effect"

const redaction = Redaction.make([Redacted.make("s3cr3t-token")])
Redaction.text(redaction, "Authorization: Bearer s3cr3t-token") // => "Authorization: Bearer <redacted>"
```

**See also**

- [`fromUrl`](Redaction.md#fromurl) for the secrets of a URL
- [`fromHeaders`](Redaction.md#fromheaders) for the secrets of request headers

## Guards

### isRedaction

Since 0.0.1. Stability: unstable.

Checks whether a value is a `Redaction`.

```ts
declare function isRedaction(u: unknown): u is Redaction
```

## Models

### Redaction

Since 0.0.1. Stability: unstable.

A set of secrets, applied longest first, that `text` replaces in any string.

```ts
interface Redaction extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: typeof TypeId
  readonly secrets: ReadonlyArray<string>
}
```

**Members**

- `secrets`: The secrets, longest first. Never printed by `toJSON`, `toString` or inspection.

**See also**

- [`make`](Redaction.md#make) for building one from secrets
- [`text`](Redaction.md#text) for applying it

## Utils

### text

Since 0.0.1. Stability: unstable.

Returns text with every secret replaced by `<redacted>` and every URL that is not local reduced to its scheme,
host and port.

**Details**

URLs are shortened first, then secrets are replaced, longest first. URLs on `localhost`, `127.0.0.0/8` and `::1`
are kept whole, apart from their secrets: they are the devnet's own endpoints and are useful to read.

**Gotchas**

A URL is recognised by its `scheme://`; a bare `host/path/key` is only redacted when the key is one of the
secrets.

```ts
declare function text(input: string): (self: Redaction) => string
declare function text(self: Redaction, input: string): string
```

**Example** (Making a log line safe)

```ts
import { Redaction } from "devnet/effect"

const line = "fork https://rpc.example.com/v3/KEY0123456789 via http://127.0.0.1:8545/health"
Redaction.text(Redaction.empty, line) // => "fork https://rpc.example.com via http://127.0.0.1:8545/health"
```

### url

Since 0.0.1. Stability: unstable.

Returns a URL reduced to its scheme, host and port, for printing in messages and errors.

**Details**

The path, query, fragment and credentials are dropped, whatever the host. A value that is not a URL becomes
`"<redacted url>"`, since it may be a secret itself.

```ts
declare function url(input: string | Redacted.Redacted<string>): string
```

**Example** (Printing a fork URL)

```ts
import { Redaction } from "devnet/effect"

Redaction.url("https://user:pass@eth-mainnet.g.alchemy.com/v2/KEY?x=1") // => "https://eth-mainnet.g.alchemy.com"
Redaction.url("not a url") // => "<redacted url>"
```
