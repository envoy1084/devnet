/**
 * A running devnet's manifest as `.env` lines, for apps that read their configuration from the environment: per
 * chain its URLs and id, the dev accounts, and each module's scalar values.
 *
 * @since 0.0.1
 */
import type * as Devnet from "../../effect/Devnet.ts"

/**
 * A name in upper snake case: `opMainnet` → `OP_MAINNET`, `aa-bundler` → `AA_BUNDLER`.
 *
 * @internal
 */
export const upperSnake = (name: string): string =>
  name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").toUpperCase()

const scalar = (value: unknown): string | undefined => {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value)
  if (typeof value === "bigint") return value.toString()
  return undefined
}

// Nested module values become one key per scalar leaf: `{ bundler: { url } }` → `_BUNDLER_URL`.
const flatten = (prefix: string, value: unknown, out: Array<readonly [string, string]>) => {
  const text = scalar(value)
  if (text !== undefined) return void out.push([prefix, text])
  if (typeof value !== "object" || value === null || Array.isArray(value)) return
  for (const [key, field] of Object.entries(value)) flatten(`${prefix}_${upperSnake(key)}`, field, out)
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
      flatten(`${key}_${upperSnake(module)}`, values, entries)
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
