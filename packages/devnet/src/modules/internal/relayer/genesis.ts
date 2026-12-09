/**
 * The bundled OP Stack superchain: genesis files for L1 900 and L2 901–905 decoded from the generated data and
 * written once into a content-addressed directory, so anvil loads them by path and a devnet's fingerprint stays
 * small.
 *
 * @since 0.0.1
 */
import * as Crypto from "node:crypto"
import * as Fs from "node:fs"
import * as Path from "node:path"
import * as Zlib from "node:zlib"
import type { Address } from "viem"

import type { OpL1Contracts } from "../../../effect/internal/chainConfig.ts"
import { defaultDataDir } from "../../../effect/internal/dataDir.ts"
import { ensurePrivateDirectory } from "../../../effect/internal/privateDirectory.ts"
import * as Source from "../../../effect/Source.ts"
import * as Data from "./data/superchain.ts"

/**
 * The L2 chain ids the bundled data has.
 *
 * @since 0.0.1
 */
export type SuperchainL2 = 901 | 902 | 903 | 904 | 905

type Alloc = Record<string, unknown>

const unpack = <A>(base64: string): A => JSON.parse(Zlib.gunzipSync(Buffer.from(base64, "base64")).toString("utf8"))

// Inside the user's private data directory: a genesis file another user planted would boot a chain with its state.
const directory = () => {
  const digest = Crypto.createHash("sha256").update(Data.l1).update(Data.l2Base).digest("hex").slice(0, 16)
  return Path.join(ensurePrivateDirectory(defaultDataDir()), `superchain-${Data.opDeployerVersion}-${digest}`)
}

// Written to a temporary name and renamed, so a concurrent writer never leaves a half-written file.
const ensure = (file: string, contents: () => unknown) => {
  if (Fs.existsSync(file)) return file
  Fs.mkdirSync(Path.dirname(file), { recursive: true })
  const temporary = `${file}.${globalThis.process.pid}.${Math.random().toString(36).slice(2)}`
  Fs.writeFileSync(temporary, JSON.stringify(contents()))
  Fs.renameSync(temporary, file)
  return file
}

const l2Genesis = (id: SuperchainL2) => {
  const base = unpack<{ readonly alloc: Alloc }>(Data.l2Base)
  const diff = unpack<{ readonly header: Record<string, unknown>; readonly alloc: Record<string, unknown | null> }>(
    Data.l2Diffs[id]!
  )
  const alloc: Alloc = { ...base.alloc }
  for (const [address, account] of Object.entries(diff.alloc)) {
    if (account === null) delete alloc[address]
    else alloc[address] = account
  }
  return { ...diff.header, alloc }
}

/**
 * The path of a chain's genesis file, written on first use.
 *
 * @internal
 */
export const genesisFile = (chain: 900 | SuperchainL2): string => {
  const root = directory()
  return chain === 900
    ? ensure(Path.join(root, "l1-900.json"), () => unpack(Data.l1))
    : ensure(Path.join(root, `l2-${chain}.json`), () => l2Genesis(chain))
}

/**
 * A chain's L1 contracts, from the generated addresses.
 *
 * @internal
 */
export const l1Contracts = (chain: SuperchainL2): OpL1Contracts => {
  const addresses = Data.addresses[chain]!
  const address = (name: string) => addresses[name] as Address
  return {
    portal: address("OptimismPortalProxy"),
    l1CrossDomainMessenger: address("L1CrossDomainMessengerProxy"),
    l1StandardBridge: address("L1StandardBridgeProxy"),
    systemConfig: address("SystemConfigProxy"),
    disputeGameFactory: address("DisputeGameFactoryProxy"),
    anchorStateRegistry: address("AnchorStateRegistryProxy"),
    ethLockbox: address("EthLockboxProxy")
  }
}

// Every bundled genesis holds Multicall3, which viem's OP Stack actions batch their reads through.
const genesisContracts = { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" as Address } }

/**
 * The sources and contracts of a superchain topology.
 *
 * @internal
 */
export const superchain = <const L2 extends SuperchainL2>(l2: ReadonlyArray<L2>) => ({
  l1: { chainId: 900 as const, source: Source.genesis({ path: genesisFile(900) }), viemContracts: genesisContracts },
  l2: Object.fromEntries(l2.map((id) => [id, {
    chainId: id,
    source: Source.genesis({ path: genesisFile(id) }),
    l1Contracts: l1Contracts(id),
    viemContracts: genesisContracts
  }])) as {
    readonly [K in L2]: {
      readonly chainId: K
      readonly source: Source.Genesis
      readonly l1Contracts: OpL1Contracts
      readonly viemContracts: typeof genesisContracts
    }
  }
})
