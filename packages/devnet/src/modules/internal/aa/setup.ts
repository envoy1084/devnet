/**
 * The `aa` module's setup half: everything it writes to a chain, once per chain fingerprint and cached.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, type Hex, numberToHex } from "viem"
import { entryPoint06Abi, entryPoint07Abi, entryPoint08Abi, entryPoint09Abi } from "viem/account-abstraction"

import * as DevnetError from "../../../effect/DevnetError.ts"
import { use } from "../../../effect/internal/chainUse.ts"
import type { SetupContext } from "../../../effect/internal/setupContextTypes.ts"
import { singletonPaymaster06Abi } from "./abis.ts"
import {
  type AccountId,
  type Deployment,
  deploymentsFor,
  type EntryPointVersion,
  entryPointVersions
} from "./catalogue.ts"
import { deployAll, type InstallStatus, stakeKernelFactory, stakePaymaster } from "./install.ts"
import { defaultDeposit, type Options, paymasterOptions } from "./options.ts"
import { contractVersionOf, paymasterDeployment, paymasterOwner } from "./paymasterContracts.ts"

type Context = SetupContext<unknown>

/** @internal */
export const entryPointAbis = {
  "0.6": entryPoint06Abi,
  "0.7": entryPoint07Abi,
  "0.8": entryPoint08Abi,
  "0.9": entryPoint09Abi
} as const

/** @internal */
export const entryPointLabels = {
  "0.6": "entryPoint06",
  "0.7": "entryPoint07",
  "0.8": "entryPoint08",
  "0.9": "entryPoint09"
} as const

/**
 * The selection an options value makes.
 *
 * @internal
 */
export const selectionOf = (options: Options) => ({
  versions: options.entryPoints ?? entryPointVersions,
  accounts: options.accounts ?? (["simple", "simple7702"] as ReadonlyArray<AccountId>)
})

const rpc = <A>(ctx: Context, method: string, params: ReadonlyArray<unknown>) =>
  use(ctx.client, (client) => client.request({ method: method as never, params: params as never }) as Promise<A>)

const loadPaymasters = (versions: ReadonlyArray<EntryPointVersion>, entryPoints: Record<string, Address>) =>
  Effect.promise(async () => {
    const data = await import("./data/paymasters.ts")
    const templates = {
      "0.6": data.singletonPaymaster06.bytecode,
      "0.7": data.singletonPaymaster07.bytecode,
      "0.8": data.singletonPaymaster08.bytecode
    } as const
    return versions.map((version): Deployment & { readonly version: EntryPointVersion } => ({
      id: `singleton-paymaster@${version}`,
      version,
      children: {},
      ...paymasterDeployment(templates[contractVersionOf(version)] as Hex, entryPoints[version]!)
    }))
  })

// Deposits up to `amount` for each paymaster, as transactions from the module's deployer.
const deposit = Effect.fnUntraced(function*(ctx: Context, paymaster: Address, amount: bigint) {
  const current = yield* use(
    ctx.client,
    (client) => client.readContract({ address: paymaster, abi: singletonPaymaster06Abi, functionName: "getDeposit" })
  )
  if (current >= amount) return
  const deployer = ctx.accounts.deployer.address
  const balance = BigInt(yield* rpc<Hex>(ctx, "eth_getBalance", [deployer, "latest"]))
  yield* rpc(ctx, "anvil_setBalance", [deployer, numberToHex(balance + amount - current)])
  const sent = yield* ctx.send({
    to: paymaster,
    data: encodeFunctionData({ abi: singletonPaymaster06Abi, functionName: "deposit" }),
    value: amount - current
  })
  if (sent.receipt.status !== "success") {
    return yield* new DevnetError.DevnetError({
      module: "aa",
      method: "setup",
      reason: new DevnetError.DeployFailed({ label: "paymaster deposit", module: "aa", cause: new Error(sent.hash) })
    })
  }
})

/**
 * Installs the selection's contracts, stakes Kernel's FactoryStaker, deploys and funds the paymasters, and returns
 * what every process rebuilds the module from.
 *
 * @internal
 */
export const setup = Effect.fnUntraced(function*(ctx: Context, options: Options) {
  const { accounts, versions } = selectionOf(options)
  const deployments = yield* Effect.promise(() => deploymentsFor(versions, accounts))
  const installed: Record<string, InstallStatus> = yield* deployAll(ctx, deployments)

  const addresses: Record<string, Address> = {}
  for (const deployment of deployments) {
    addresses[deployment.id] = deployment.address
    for (const [label, address] of Object.entries(deployment.children)) addresses[`${deployment.id}/${label}`] = address
  }

  if (accounts.includes("kernel@3.3") && options.staking?.factories !== false) {
    yield* stakeKernelFactory(ctx, {
      staker: addresses["kernel-factory-staker"]!,
      factory: addresses["kernel-factory@0.3.3"]!
    })
  }

  const paymasters: Record<string, Address> = {}
  const paymaster = paymasterOptions(options)
  if (paymaster !== undefined) {
    const entryPointAddresses = Object.fromEntries(
      versions.map((version) => [version, addresses[`entrypoint@${version}`]!])
    )
    const planned = yield* loadPaymasters(versions, entryPointAddresses)
    Object.assign(installed, yield* deployAll(ctx, planned))
    for (const deployment of planned) {
      paymasters[deployment.version] = deployment.address
      addresses[deployment.id] = deployment.address
      yield* deposit(ctx, deployment.address, paymaster.deposit?.initial ?? defaultDeposit)
      yield* stakePaymaster(ctx, {
        paymaster: deployment.address,
        entryPoint: entryPointAddresses[deployment.version]!,
        owner: paymasterOwner.address
      })
    }
  }

  const entryPoints: Record<string, unknown> = {}
  for (const version of versions) {
    entryPoints[version] = yield* ctx.at({
      label: entryPointLabels[version],
      abi: entryPointAbis[version],
      address: addresses[`entrypoint@${version}`]!
    })
  }
  return { entryPoints, addresses, paymasters, installed }
})
