/**
 * @since 0.0.1
 */
const quote = 0x22
const backslash = 0x5c
const colon = 0x3a
const comma = 0x2c
const openBrace = 0x7b
const closeBrace = 0x7d
const openBracket = 0x5b
const closeBracket = 0x5d

const isWhitespace = (byte: number) => byte === 0x20 || byte === 0x0a || byte === 0x0d || byte === 0x09

const decoder = new TextDecoder()

/**
 * The raw bytes of the values of `keep` in a JSON object, found by scanning bytes: the other values are skipped
 * without being decoded, so a dump larger than the longest JavaScript string can be filtered.
 *
 * @internal
 */
export const topLevelValues = (
  bytes: Uint8Array,
  keep: ReadonlySet<string>
): ReadonlyMap<string, Uint8Array> => {
  const values = new Map<string, Uint8Array>()
  let index = bytes.indexOf(openBrace)
  if (index === -1) throw new Error("the state is not a JSON object")
  index++
  for (;;) {
    while (index < bytes.length && (isWhitespace(bytes[index]!) || bytes[index] === comma)) index++
    if (index >= bytes.length || bytes[index] === closeBrace) return values
    if (bytes[index] !== quote) throw new Error(`expected a key at byte ${index}`)
    const keyStart = index + 1
    index = keyStart
    while (bytes[index] !== quote) index += bytes[index] === backslash ? 2 : 1
    const key = decoder.decode(bytes.subarray(keyStart, index))
    index = bytes.indexOf(colon, index) + 1
    while (isWhitespace(bytes[index]!)) index++
    const valueStart = index
    index = skipValue(bytes, index)
    if (keep.has(key)) values.set(key, bytes.subarray(valueStart, index))
  }
}

// The index just after the JSON value starting at `start`.
const skipValue = (bytes: Uint8Array, start: number): number => {
  let index = start
  let depth = 0
  let inString = false
  for (; index < bytes.length; index++) {
    const byte = bytes[index]!
    if (inString) {
      if (byte === backslash) index++
      else if (byte === quote) {
        inString = false
        if (depth === 0) return index + 1
      }
      continue
    }
    if (byte === quote) inString = true
    else if (byte === openBrace || byte === openBracket) depth++
    else if (byte === closeBrace || byte === closeBracket) {
      if (depth === 0) return index
      depth--
      if (depth === 0) return index + 1
    } else if (depth === 0 && (byte === comma || isWhitespace(byte))) return index
  }
  return index
}

type Account = Readonly<Record<string, unknown>> & { readonly storage?: Readonly<Record<string, string>> }

const sortedEntries = <A>(record: Readonly<Record<string, A>>) =>
  Object.entries(record)
    .map(([key, value]) => [key.toLowerCase(), value] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))

/**
 * The accounts of a dump with addresses and storage slots lower-cased and sorted, so the same state always gives
 * the same bytes.
 *
 * @internal
 */
export const canonicalAccounts = (accounts: Readonly<Record<string, Account>>): Record<string, Account> =>
  Object.fromEntries(
    sortedEntries(accounts).map(([address, account]) => [
      address,
      account.storage === undefined ? account : {
        ...account,
        storage: Object.fromEntries(sortedEntries(account.storage).map(([slot, value]) => [slot, value.toLowerCase()]))
      }
    ])
  )

/**
 * A slim dump: what anvil's `--load-state` needs to restore every account and the head, without the history.
 *
 * @internal
 */
export interface Slim {
  /** The canonical JSON bytes. */
  readonly json: Uint8Array
  /** The head block's environment, as anvil dumps it. */
  readonly block: { readonly number: string; readonly timestamp: string; readonly basefee?: number | string }
  readonly accounts: number
}

/**
 * Turns anvil's full JSON dump into a slim, canonical one: `block`, `accounts` and `best_block_number` are kept; the
 * blocks, transactions and historical states are dropped unread.
 *
 * @internal
 */
export const slim = (full: Uint8Array): Slim => {
  const values = topLevelValues(full, new Set(["block", "accounts", "best_block_number"]))
  const blockBytes = values.get("block")
  const accountsBytes = values.get("accounts")
  if (blockBytes === undefined || accountsBytes === undefined) throw new Error("the state has no block or accounts")
  const accounts = canonicalAccounts(JSON.parse(decoder.decode(accountsBytes)))
  const blockText = decoder.decode(blockBytes)
  const best = values.get("best_block_number")
  const json = `{"block":${blockText},"accounts":${JSON.stringify(accounts)},"best_block_number":${
    best === undefined ? "null" : decoder.decode(best)
  },"blocks":[],"transactions":[],"historical_states":null}`
  return {
    json: new TextEncoder().encode(json),
    block: JSON.parse(blockText),
    accounts: Object.keys(accounts).length
  }
}
