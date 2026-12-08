import type * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import { type Address, type Client, encodeFunctionData, type Hex, parseEther, toHex } from "viem"
import { entryPoint07Address, type UserOperation } from "viem/account-abstraction"
import { deployContract, readContract, waitForTransactionReceipt, writeContract } from "viem/actions"

import type * as Chain from "devnet/effect/Chain"

import {
  probeAccountAbi,
  probeFactoryAbi,
  probeFactoryBytecode,
  probePaymasterAbi,
  probePaymasterBytecode,
  probeTargetAbi,
  probeTargetBytecode
} from "../../../fixtures/contracts/erc7562Probes.ts"
import type { Case } from "./cases.ts"

/** The probes on a chain: one target, and an unstaked and a staked factory and paymaster. */
export interface Probes {
  readonly target: Address
  readonly factories: { readonly unstaked: Address; readonly staked: Address }
  readonly paymasters: { readonly unstaked: Address; readonly staked: Address }
}

const deploy = async (client: Client, abi: ReadonlyArray<unknown>, bytecode: Hex, args?: ReadonlyArray<unknown>) => {
  const hash = await deployContract(client as never, { abi, bytecode, args, account: (client as any).account } as never)
  return (await waitForTransactionReceipt(client as never, { hash })).contractAddress!
}

const call = async (
  client: Client,
  address: Address,
  abi: ReadonlyArray<unknown>,
  functionName: string,
  args: Array<unknown>,
  value?: bigint
) => {
  const hash = await writeContract(
    client as never,
    { address, abi, functionName, args, value, account: (client as any).account } as never
  )
  await waitForTransactionReceipt(client as never, { hash })
}

/** Deploys the probes (EntryPoint v0.7): staked ones hold 1 ether for a day; every probe holds ether to spend. */
export const deployProbesWith = async (client: Client): Promise<Probes> => {
  const target = await deploy(client, probeTargetAbi, probeTargetBytecode)
  const make = (abi: ReadonlyArray<unknown>, bytecode: Hex) =>
    deploy(client, abi, bytecode, [entryPoint07Address, target])
  const factories = {
    unstaked: await make(probeFactoryAbi, probeFactoryBytecode),
    staked: await make(probeFactoryAbi, probeFactoryBytecode)
  }
  const paymasters = {
    unstaked: await make(probePaymasterAbi, probePaymasterBytecode),
    staked: await make(probePaymasterAbi, probePaymasterBytecode)
  }
  for (const address of [factories.staked, paymasters.staked]) {
    await call(client, address, probeFactoryAbi, "addStake", [86_400], parseEther("1"))
  }
  for (const address of [paymasters.unstaked, paymasters.staked]) {
    await call(client, address, probePaymasterAbi, "deposit", [], parseEther("10"))
  }
  for (const address of [target, factories.unstaked, factories.staked, paymasters.unstaked, paymasters.staked]) {
    await client.request({ method: "anvil_setBalance" as never, params: [address, toHex(parseEther("10"))] as never })
  }
  return { target, factories, paymasters }
}

/** `deployProbesWith` on a devnet chain. */
export const deployProbes = (chain: Chain.Handle<string, any>): Effect.Effect<Probes, unknown> =>
  chain.use(deployProbesWith)

const gas = {
  callGasLimit: BigInt(100_000),
  // A factory deploys a ProbeAccount, about a million gas of code deposit.
  verificationGasLimit: BigInt(3_000_000),
  preVerificationGas: BigInt(80_000),
  maxFeePerGas: BigInt(2_000_000_000),
  maxPriorityFeePerGas: BigInt(1_000_000_000)
}

/**
 * The user operation of a case: the action in the account's signature, the factory's `createAccount` or the
 * paymaster's data. The account is deployed beforehand unless the factory is the case, and staked when it is the
 * staked entity. Each case gets its own salt, so its own account.
 */
export const operationWith = async (
  client: Client,
  probes: Probes,
  scenario: Case,
  salt: bigint,
  overrides: Partial<UserOperation<"0.7">> = {}
): Promise<UserOperation<"0.7">> => {
  const factory = scenario.entity === "factory" && scenario.staked
    ? probes.factories.staked
    : probes.factories.unstaked
  const sender = await readContract(client as never, {
    address: factory,
    abi: probeFactoryAbi,
    functionName: "accountAddress",
    args: [salt]
  }) as Address
  const action = toHex(scenario.action)
  await client.request({ method: "anvil_setBalance" as never, params: [sender, toHex(parseEther("10"))] as never })
  if (scenario.entity !== "factory") await call(client, factory, probeFactoryAbi, "createAccount", ["0x", salt])
  if (scenario.entity === "account" && scenario.staked) {
    await call(client, sender, probeAccountAbi, "addStake", [86_400], parseEther("1"))
  }
  const paymaster = scenario.entity === "paymaster"
    ? {
      paymaster: scenario.staked ? probes.paymasters.staked : probes.paymasters.unstaked,
      paymasterVerificationGasLimit: BigInt(1_000_000),
      paymasterPostOpGasLimit: BigInt(50_000),
      paymasterData: action
    }
    : {}
  return {
    sender,
    nonce: BigInt(0),
    ...(scenario.entity === "factory"
      ? {
        factory,
        factoryData: encodeFunctionData({ abi: probeFactoryAbi, functionName: "createAccount", args: [action, salt] })
      }
      : {}),
    callData: encodeFunctionData({ abi: probeAccountAbi, functionName: "execute" }),
    ...gas,
    ...paymaster,
    signature: scenario.entity === "account" ? action : "0x",
    ...overrides
  } as UserOperation<"0.7">
}

/** `operationWith` on a devnet chain. */
export const operationFor = (
  chain: Chain.Handle<string, any>,
  probes: Probes,
  scenario: Case,
  salt: bigint,
  overrides?: Partial<UserOperation<"0.7">>
): Effect.Effect<UserOperation<"0.7">, unknown> =>
  chain.use((client) => operationWith(client, probes, scenario, salt, overrides))

/** A short readable name of a case. */
export const caseName = (scenario: Case) =>
  `${scenario.entity}${scenario.staked ? " (staked)" : ""}: ${
    scenario.action === "" ? "(nothing)" : scenario.action
  } → ${scenario.expect}`

/** What a bundler error says: its ERC-7769 code and message (`undefined` for a success). */
export const rejectionOf = (
  exit: Exit.Exit<unknown, { readonly reason: unknown }>
): { readonly code?: number; readonly reason?: string } | undefined =>
  Exit.isFailure(exit) && exit.cause.reasons[0]?._tag === "Fail"
    ? exit.cause.reasons[0].error.reason as { readonly code?: number; readonly reason?: string }
    : undefined
