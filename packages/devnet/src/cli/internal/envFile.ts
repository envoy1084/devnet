/**
 * A running devnet's manifest as `.env` lines, for apps that read their configuration from the environment: per
 * chain its URLs and id, the dev accounts, and each module's values (a contract as its address).
 *
 * @since 0.0.1
 */
import type * as Devnet from "../../effect/Devnet.ts"
import { upperSnake } from "../../effect/internal/names.ts"

const scalar = (value: unknown): string | undefined => {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value)
  if (typeof value === "bigint") return value.toString()
  return undefined
}

// Bookkeeping that says how a module set the chain up, not a value an app reads.
const skipped = new Set(["installed"])

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

// Stored module data tags a contract as `{ $contract: { address, … } }` and a bigint as `{ $bigint }`: a contract's
// value is its address.
const tagged = (value: unknown): string | undefined => {
  if (!isRecord(value)) return undefined
  const contract = value.$contract
  if (isRecord(contract) && typeof contract.address === "string") return contract.address
  return typeof value.$bigint === "string" ? value.$bigint : undefined
}

// Nested module values become one key per scalar leaf: `{ bundler: { url } }` → `_BUNDLER_URL`.
const flatten = (prefix: string, value: unknown, out: Array<readonly [string, string]>) => {
  const text = scalar(value) ?? tagged(value)
  if (text !== undefined) return void out.push([prefix, text])
  if (!isRecord(value)) return
  for (const [key, field] of Object.entries(value)) {
    if (!skipped.has(key)) flatten(`${prefix}_${upperSnake(key)}`, field, out)
  }
}

// A module's manifest entry: what its setup stored (`setup.data`; its ABIs are not values) and what its start
// published (`start`), both directly under the module's name. The first key wins when two values flatten to one name.
const moduleEntries = (prefix: string, entry: unknown): ReadonlyArray<readonly [string, string]> => {
  const out: Array<readonly [string, string]> = []
  if (!isRecord(entry)) return out
  if (isRecord(entry.setup)) flatten(prefix, entry.setup.data, out)
  flatten(prefix, entry.start, out)
  for (const [key, value] of Object.entries(entry)) {
    if (key !== "setup" && key !== "start" && !skipped.has(key)) flatten(`${prefix}_${upperSnake(key)}`, value, out)
  }
  const seen = new Set<string>()
  return out.filter(([name]) => !seen.has(name) && Boolean(seen.add(name)))
}

const quote = (value: string) => (/^[\w.:/@+-]*$/.test(value) ? value : JSON.stringify(value))

/**
 * The `.env` entries of a manifest, in a stable order: chains in declaration order, then the dev accounts of the
 * first chain. Keys start with `prefix` (`DEVNET_` by default).
 *
 * @internal
 */
export const envEntries = (
  manifest: Devnet.Manifest,
  prefix = "DEVNET_"
): ReadonlyArray<readonly [string, string]> => {
  const entries: Array<readonly [string, string]> = []
  const chains = Object.entries(manifest.chains)
  for (const [name, chain] of chains) {
    const key = `${prefix}${upperSnake(name)}`
    entries.push([`${key}_RPC_URL`, chain.rpcUrl], [`${key}_WS_URL`, chain.wsUrl], [
      `${key}_CHAIN_ID`,
      String(chain.chainId)
    ])
    for (const [module, values] of Object.entries(chain.modules)) {
      entries.push(...moduleEntries(`${key}_${upperSnake(module)}`, values))
    }
  }
  const accounts = chains[0]?.[1].accounts ?? []
  accounts.forEach((account, index) => {
    entries.push([`${prefix}ACCOUNT_${index}_ADDRESS`, account.address], [
      `${prefix}ACCOUNT_${index}_PRIVATE_KEY`,
      account.privateKey
    ])
  })
  return entries
}

/**
 * The `.env` file of a manifest.
 *
 * @internal
 */
export const envFile = (manifest: Devnet.Manifest, prefix?: string): string =>
  [
    `# Written by \`devnet up\` for "${manifest.devnet}"; removed when it stops. Dev keys only: never fund them.`,
    ...envEntries(manifest, prefix).map(([key, value]) => `${key}=${quote(value)}`)
  ].join("\n") + "\n"
