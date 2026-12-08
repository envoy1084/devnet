/**
 * The account constructors `aa` gives for its selected catalogue entries: SimpleAccount natively, Simple7702 through
 * viem, and Kernel, Safe and Safe7579 through `permissionless` (an optional peer, loaded when first used).
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type * as PermissionlessAccounts from "permissionless/accounts"
import type { Address, Client, LocalAccount, PrivateKeyAccount } from "viem"
import { type SmartAccount, toSimple7702SmartAccount } from "viem/account-abstraction"

import type * as Chain from "../../../../effect/Chain.ts"
import * as DevnetError from "../../../../effect/DevnetError.ts"
import type { AccountId, EntryPointVersion } from "../catalogue.ts"
import { toSimpleAccount } from "./simple.ts"

type Accounts = typeof PermissionlessAccounts

const rhinestoneAttester: Address = "0x000000333034E9f539ce08819E12c1b8Cb29084d"

const permissionlessMissing = () =>
  new DevnetError.DevnetError({
    module: "aa",
    method: "accounts",
    reason: new DevnetError.PackageMissing({
      package: "permissionless",
      feature: "aa's Kernel and Safe accounts",
      range: "^0.5.2"
    })
  })

/**
 * Loads `permissionless/accounts`, or fails with `PackageMissing` naming the package to install.
 *
 * @internal
 */
export const loadPermissionless = (
  load: () => Promise<Accounts> = () => import("permissionless/accounts")
): Effect.Effect<Accounts, DevnetError.DevnetError> => Effect.tryPromise({ try: load, catch: permissionlessMissing })

/** @internal */
export interface AccountHelpers {
  readonly simple?: (options: {
    readonly owner: LocalAccount
    readonly entryPoint?: EntryPointVersion | undefined
    readonly index?: bigint | undefined
  }) => Effect.Effect<SmartAccount, DevnetError.DevnetError>
  readonly simple7702?: (options: {
    readonly owner: PrivateKeyAccount
    readonly entryPoint?: "0.8" | "0.9" | undefined
  }) => Effect.Effect<SmartAccount, DevnetError.DevnetError>
  readonly kernel?: (options: {
    readonly owner: LocalAccount
    readonly eip7702?: boolean | undefined
    readonly index?: bigint | undefined
  }) => Effect.Effect<SmartAccount, DevnetError.DevnetError>
  readonly safe?: (options: {
    readonly owners: ReadonlyArray<LocalAccount>
    readonly threshold?: bigint | undefined
    readonly entryPoint?: "0.6" | "0.7" | undefined
    readonly saltNonce?: bigint | undefined
  }) => Effect.Effect<SmartAccount, DevnetError.DevnetError>
  readonly safe7579?: (options: {
    readonly owners: ReadonlyArray<LocalAccount>
    readonly threshold?: bigint | undefined
    readonly saltNonce?: bigint | undefined
  }) => Effect.Effect<SmartAccount, DevnetError.DevnetError>
}

/**
 * The constructors of the selected accounts on one chain; versions default to the newest selected one each account
 * supports.
 *
 * @internal
 */
export const accountHelpers = (input: {
  readonly chain: Chain.Handle<string, any>
  readonly versions: ReadonlyArray<EntryPointVersion>
  readonly accounts: ReadonlyArray<AccountId>
  readonly addresses: Readonly<Record<string, Address>>
}): AccountHelpers => {
  const { accounts, addresses, chain, versions } = input
  const client = chain.client as Client
  const newest = <V extends EntryPointVersion>(supported: ReadonlyArray<V>): V =>
    [...supported].reverse().find((version) => versions.includes(version))!
  const entryPointOf = (version: EntryPointVersion) => addresses[`entrypoint@${version}`]!
  const helpers: Record<string, unknown> = {}

  if (accounts.includes("simple")) {
    helpers.simple = (options: Parameters<NonNullable<AccountHelpers["simple"]>>[0]) => {
      const version = options.entryPoint ?? newest(versions)
      return chain.use(() =>
        toSimpleAccount(client, {
          owner: options.owner,
          version,
          entryPoint: entryPointOf(version),
          factory: addresses[`simple-account-factory@${version}`]!,
          index: options.index
        })
      )
    }
  }
  if (accounts.includes("simple7702")) {
    helpers.simple7702 = (options: Parameters<NonNullable<AccountHelpers["simple7702"]>>[0]) => {
      const version = options.entryPoint ?? newest(["0.8", "0.9"] as const)
      return chain.use(() =>
        toSimple7702SmartAccount({
          client,
          owner: options.owner,
          entryPoint: version,
          implementation: addresses[`simple7702-account@${version}`]!
        } as never) as Promise<SmartAccount>
      )
    }
  }
  if (accounts.includes("kernel@3.3")) {
    helpers.kernel = (options: Parameters<NonNullable<AccountHelpers["kernel"]>>[0]) =>
      Effect.flatMap(loadPermissionless(), (permissionless) =>
        chain.use(() => {
          const entryPoint = { address: entryPointOf("0.7"), version: "0.7" } as const
          return (options.eip7702 === true
            ? permissionless.to7702KernelSmartAccount({
              client,
              owner: options.owner,
              entryPoint,
              version: "0.3.3",
              accountLogicAddress: addresses["kernel@0.3.3"]
            } as never)
            : permissionless.toKernelSmartAccount({
              client,
              owners: [options.owner],
              entryPoint,
              version: "0.3.3",
              index: options.index
            } as never)) as Promise<SmartAccount>
        }))
  }
  const safe = (
    options: {
      readonly owners: ReadonlyArray<LocalAccount>
      readonly threshold?: bigint | undefined
      readonly saltNonce?: bigint | undefined
    },
    version: "0.6" | "0.7",
    extra: Readonly<Record<string, unknown>>
  ) =>
    Effect.flatMap(loadPermissionless(), (permissionless) =>
      chain.use(() =>
        permissionless.toSafeSmartAccount({
          client,
          owners: [...options.owners],
          threshold: options.threshold,
          saltNonce: options.saltNonce,
          version: "1.4.1",
          entryPoint: { address: entryPointOf(version), version },
          ...extra
        } as never) as Promise<SmartAccount>
      ))
  if (accounts.includes("safe@1.4.1")) {
    helpers.safe = (options: Parameters<NonNullable<AccountHelpers["safe"]>>[0]) =>
      safe(options, options.entryPoint ?? newest(["0.6", "0.7"] as const), {})
  }
  if (accounts.includes("safe7579")) {
    helpers.safe7579 = (options: Parameters<NonNullable<AccountHelpers["safe7579"]>>[0]) =>
      safe(options, "0.7", {
        safe4337ModuleAddress: addresses["safe7579-adapter"],
        erc7579LaunchpadAddress: addresses["safe7579-launchpad"],
        // The launchpad has the registry trust at least one attester; none of the modules it installs needs an
        // attestation, so Rhinestone's attester is trusted without attesting anything.
        attesters: [rhinestoneAttester],
        attestersThreshold: 1
      })
  }
  return helpers as AccountHelpers
}
