/**
 * viem chain objects for devnet chains.
 *
 * A devnet chain keeps its family's viem template (formatters, serializers, fees, so OP and Tempo transactions
 * decode) but has its own id and local RPC URLs. `localChain` makes one for a fresh chain, keeping only contracts
 * at fixed addresses (the OP predeploys); `mirrorChain` makes one for a fork, keeping the real chain's contracts
 * that exist at the fork block.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { Chain, ChainContract } from "viem"

type Contracts = NonNullable<Chain["contracts"]>
type ContractEntry = Contracts[string]

/**
 * A chain template re-keyed for a local node.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type LocalChain<chain extends Chain, id extends number = number> =
  & Omit<chain, "id" | "name" | "rpcUrls" | "testnet" | "sourceId" | "contracts">
  & {
    readonly id: id
    readonly name: string
    readonly rpcUrls: {
      readonly default: { readonly http: readonly [string]; readonly webSocket?: readonly [string] | undefined }
    }
    readonly testnet: true
    readonly sourceId?: number | undefined
    readonly contracts?: Contracts | undefined
  }

const isFixedAddress = (entry: ContractEntry): entry is ChainContract =>
  entry !== undefined && "address" in entry && typeof entry.address === "string"

// OP Stack predeploys live at 0x4200…; they exist on every OP chain, local ones included.
const isPredeploy = (entry: ContractEntry) =>
  isFixedAddress(entry) && entry.address.toLowerCase().startsWith("0x42000000000000000000000000000000000000")

const rpcUrls = (rpcUrl: string, wsUrl: string | undefined) => ({
  default: wsUrl === undefined ? { http: [rpcUrl] as const } : { http: [rpcUrl] as const, webSocket: [wsUrl] as const }
})

/**
 * Returns a template re-keyed for a fresh local chain: its id, name and local URLs, `testnet: true`, and only the
 * contracts that exist on any chain of the family (the OP predeploys) plus `contracts`.
 *
 * **Example** (An OP Stack chain on a local node)
 *
 * ```ts import.meta.vitest
 * import { optimism } from "viem/chains"
 * import { localChain } from "devnet/viem"
 *
 * const chain = localChain(optimism, { id: 901, rpcUrl: "http://127.0.0.1:8545" })
 * chain.id // => 901
 * chain.contracts?.l1Block?.address // => "0x4200000000000000000000000000000000000015"
 * chain.contracts?.portal // => undefined
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export function localChain<const chain extends Chain, const id extends number>(template: chain, parameters: {
  readonly id: id
  readonly rpcUrl: string
  readonly wsUrl?: string | undefined
  readonly name?: string | undefined
  readonly sourceId?: number | undefined
  readonly contracts?: Contracts | undefined
}): LocalChain<chain, id> {
  const predeploys = Object.fromEntries(
    Object.entries(template.contracts ?? {}).filter(([, entry]) => isPredeploy(entry))
  )
  return {
    ...template,
    id: parameters.id,
    name: parameters.name ?? `${template.name} (devnet)`,
    rpcUrls: rpcUrls(parameters.rpcUrl, parameters.wsUrl),
    testnet: true,
    sourceId: parameters.sourceId,
    contracts: { ...predeploys, ...parameters.contracts }
  } as unknown as LocalChain<chain, id>
}

/**
 * Returns a real chain re-keyed for a local fork of it: local URLs, `testnet: true`, contracts keyed by the parent
 * chain re-keyed to `sourceId`, and contracts created after `forkBlock` dropped.
 *
 * **Example** (A fork of Base at a block)
 *
 * ```ts import.meta.vitest
 * import { base } from "viem/chains"
 * import { mirrorChain } from "devnet/viem"
 *
 * const chain = mirrorChain(base, { rpcUrl: "http://127.0.0.1:8546", sourceId: 31337, forkBlock: BigInt(20_000_000) })
 * chain.id // => 8453
 * chain.contracts?.multicall3?.address // => "0xca11bde05977b3631167028862be2a173976ca11"
 * Object.keys(chain.contracts?.portal ?? {}) // => ["31337"]
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export function mirrorChain<const chain extends Chain>(real: chain, parameters: {
  readonly rpcUrl: string
  readonly wsUrl?: string | undefined
  readonly id?: number | undefined
  readonly sourceId?: number | undefined
  readonly forkBlock?: bigint | undefined
}): LocalChain<chain, chain["id"]> {
  const existsAt = (entry: { readonly blockCreated?: number | undefined }) =>
    parameters.forkBlock === undefined || entry.blockCreated === undefined ||
    BigInt(entry.blockCreated) <= parameters.forkBlock
  const contracts: Record<string, ContractEntry> = {}
  for (const [name, entry] of Object.entries(real.contracts ?? {})) {
    if (entry === undefined) continue
    if (isFixedAddress(entry)) {
      if (existsAt(entry)) contracts[name] = entry
      continue
    }
    // Keyed by the parent chain's id: keep the parent's entry, under the local parent's id.
    const parent = real.sourceId === undefined ? undefined : (entry as Record<number, ContractEntry>)[real.sourceId]
    if (parent === undefined || !isFixedAddress(parent) || !existsAt(parent)) continue
    contracts[name] = { [parameters.sourceId ?? real.sourceId!]: parent } as ContractEntry
  }
  return {
    ...real,
    id: parameters.id ?? real.id,
    rpcUrls: rpcUrls(parameters.rpcUrl, parameters.wsUrl),
    testnet: true,
    sourceId: parameters.sourceId ?? real.sourceId,
    contracts
  } as unknown as LocalChain<chain, chain["id"]>
}
