/**
 * What the `aa` module installs for a selection of EntryPoint versions and accounts, and which selections work.
 *
 * The vendors' data files are imported only when selected, so a bundle that never selects Safe never loads its
 * bytecode.
 *
 * @since 0.0.1
 */
import type { Address, Hex } from "viem"

/** @internal */
export type EntryPointVersion = "0.6" | "0.7" | "0.8" | "0.9"

/** @internal */
export type AccountId = "simple" | "simple7702" | "kernel@3.3" | "safe@1.4.1" | "safe7579"

/** @internal */
export const entryPointVersions: ReadonlyArray<EntryPointVersion> = ["0.6", "0.7", "0.8", "0.9"]

/** @internal */
export const accountIds: ReadonlyArray<AccountId> = ["simple", "simple7702", "kernel@3.3", "safe@1.4.1", "safe7579"]

/**
 * The EntryPoint versions each account works with.
 */
const compatibility: { readonly [A in AccountId]: ReadonlyArray<EntryPointVersion> } = {
  simple: entryPointVersions,
  simple7702: ["0.8", "0.9"],
  "kernel@3.3": ["0.7"],
  "safe@1.4.1": ["0.6", "0.7"],
  safe7579: ["0.7"]
}

/**
 * The first account the selected versions cannot serve, as the message `aa` throws.
 *
 * @internal
 */
export const incompatibility = (
  accounts: ReadonlyArray<AccountId>,
  versions: ReadonlyArray<EntryPointVersion>
): string | undefined => {
  for (const account of accounts) {
    const supported = compatibility[account]
    if (!supported.some((version) => versions.includes(version))) {
      return `aa: "${account}" requires EntryPoint ${supported.map((version) => `"${version}"`).join(" or ")}`
    }
  }
  return undefined
}

/**
 * One contract to deploy by replaying its CREATE2 calldata through `factory`.
 *
 * @internal
 */
export interface Deployment {
  readonly id: string
  readonly factory: Address
  readonly address: Address
  readonly calldata: Hex
  readonly children: Readonly<Record<string, Address>>
}

interface DataEntry {
  readonly factory: string
  readonly address: string
  readonly calldata: string
  readonly children?: Readonly<Record<string, string>> | undefined
}

const deployment = (id: string, entry: DataEntry): Deployment => ({
  id,
  factory: entry.factory as Address,
  address: entry.address as Address,
  calldata: entry.calldata as Hex,
  children: (entry.children ?? {}) as Readonly<Record<string, Address>>
})

const suffix = { "0.6": "06", "0.7": "07", "0.8": "08", "0.9": "09" } as const

/**
 * The deployments a selection needs, in install order: EntryPoints first, then each account's contracts, without
 * duplicates.
 *
 * @internal
 */
export const deploymentsFor = async (
  versions: ReadonlyArray<EntryPointVersion>,
  accounts: ReadonlyArray<AccountId>
): Promise<ReadonlyArray<Deployment>> => {
  const out = new Map<string, Deployment>()
  const add = (id: string, entry: DataEntry) => out.set(id, deployment(id, entry))
  const entryPoints = await import("./data/entrypoints.ts")
  for (const version of versions) {
    add(`entrypoint@${version}`, entryPoints[`entryPoint${suffix[version]}`])
  }
  if (accounts.includes("simple")) {
    const simple = await import("./data/simple.ts")
    for (const version of versions) {
      add(`simple-account-factory@${version}`, simple[`simpleAccountFactory${suffix[version]}`])
    }
  }
  if (accounts.includes("simple7702")) {
    const simple7702 = await import("./data/simple7702.ts")
    if (versions.includes("0.8")) add("simple7702-account@0.8", simple7702.simple7702Account08)
    if (versions.includes("0.9")) add("simple7702-account@0.9", simple7702.simple7702Account09)
  }
  if (accounts.includes("kernel@3.3")) {
    const kernel = await import("./data/kernel.ts")
    add("kernel-ecdsa-validator@0.3.1", kernel.kernelEcdsaValidator031)
    add("kernel@0.3.3", kernel.kernel033)
    add("kernel-factory@0.3.3", kernel.kernelFactory033)
    add("kernel-factory-staker", kernel.kernelFactoryStaker)
  }
  if (accounts.includes("safe@1.4.1") || accounts.includes("safe7579")) {
    // The Safe 1.4.1 core is the `safe` module's, shipped once for both; its deploy data only, without the ABIs.
    const core = await import("../safe/data/deployments.ts")
    add("safe-singleton@1.4.1", core.safeSingleton141)
    add("safe-proxy-factory@1.4.1", core.safeProxyFactory141)
    add("safe-multi-send@1.4.1", core.safeMultiSend141)
    add("safe-multi-send-call-only@1.4.1", core.safeMultiSendCallOnly141)
    if (accounts.includes("safe@1.4.1")) {
      const safe = await import("./data/safe.ts")
      if (versions.includes("0.6")) {
        add("safe-4337-module@0.6", safe.safe4337Module06)
        add("safe-module-setup@0.6", safe.safeModuleSetup06)
      }
      if (versions.includes("0.7")) {
        add("safe-4337-module@0.7", safe.safe4337Module07)
        add("safe-module-setup@0.7", safe.safeModuleSetup07)
      }
    }
  }
  if (accounts.includes("safe7579")) {
    const safe7579 = await import("./data/safe7579.ts")
    add("erc7484-registry", safe7579.erc7484Registry)
    add("safe7579-adapter", safe7579.safe7579Adapter)
    add("safe7579-launchpad", safe7579.safe7579Launchpad)
  }
  return [...out.values()]
}
