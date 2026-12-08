import * as Effect from "effect/Effect"
import { toSimpleSmartAccount } from "permissionless/accounts"
import { type Address, type Client, concat, encodeFunctionData, type Hex, type LocalAccount } from "viem"
import {
  entryPoint06Address,
  entryPoint07Address,
  entryPoint08Address,
  entryPoint09Address,
  type SmartAccount,
  type UserOperation
} from "viem/account-abstraction"
import { deployContract, waitForTransactionReceipt } from "viem/actions"

import * as SetupModule from "devnet/effect/SetupModule"
import * as entryPoints from "devnet/modules/internal/aa/data/entrypoints"
import * as simple from "devnet/modules/internal/aa/data/simple"
import * as simple7702 from "devnet/modules/internal/aa/data/simple7702"

import { testAccountAbi, testAccountBytecode } from "../../fixtures/contracts/testAccount.ts"

const create2Deployer = "0x4e59b44847b379578588920ca78fbf26c0b4956c"

/** Every AA contract a test chain needs: each replayed through the CREATE2 deployer from 013.1's calldata. */
export const aaDeployments: ReadonlyArray<{ readonly label: string; readonly address: Hex; readonly calldata: Hex }> = [
  ...Object.values(entryPoints),
  ...Object.values(simple),
  ...Object.values(simple7702)
].map((entry) => ({ label: entry.address, address: entry.address, calldata: entry.calldata }))

/**
 * Deploys the EntryPoints v0.6–v0.9, their SimpleAccount factories and the Simple7702 delegates on the chains it
 * lists: real deployments, as the `aa` module will make them.
 */
export const aaContracts = <const Chains extends string>(chains: ReadonlyArray<Chains>) =>
  SetupModule.make({
    name: "aaContracts",
    version: "1",
    chains,
    setup: (ctx) =>
      Effect.forEach(aaDeployments, (deployment) =>
        ctx.send({ to: create2Deployer, data: deployment.calldata, gas: BigInt(16_000_000) }), { discard: true }).pipe(
          Effect.as({ deployed: aaDeployments.length })
        )
  })

/** The EntryPoint versions the bundler serves. */
export const versions = ["0.6", "0.7", "0.8", "0.9"] as const
export type Version = (typeof versions)[number]

const factories = {
  "0.6": simple.simpleAccountFactory06.address,
  "0.7": simple.simpleAccountFactory07.address,
  "0.8": simple.simpleAccountFactory08.address,
  "0.9": simple.simpleAccountFactory09.address
} as const

const entryPointOf = {
  "0.6": entryPoint06Address,
  "0.7": entryPoint07Address,
  "0.8": entryPoint08Address,
  "0.9": entryPoint09Address
} as const

/**
 * A permissionless SimpleAccount on `version`'s EntryPoint, owned by `owner`. v0.9 signs like v0.8 (the same EIP-712
 * user operation hash) with the v0.9 factory.
 */
export const simpleAccount = (client: Client, version: Version, owner: LocalAccount, index = BigInt(0)) =>
  toSimpleSmartAccount({
    client,
    owner,
    index,
    entryPoint: { address: entryPointOf[version], version: version === "0.9" ? "0.8" : version },
    ...(version === "0.8" ? {} : { factoryAddress: factories[version] })
  } as never) as Promise<SmartAccount>

/** The EntryPoint address of a version. */
export const entryPointAddress = (version: Version): Address => entryPointOf[version]

/**
 * A signed user operation from `account` (deploying it on its first op) that sends `value` wei to `to`, with fixed
 * generous gas and the given fees.
 */
export const signedOperation = async (
  account: SmartAccount,
  version: Version,
  chainId: number,
  call: { readonly to: Address; readonly value?: bigint | undefined; readonly data?: Hex | undefined },
  options: {
    readonly nonce?: bigint | undefined
    readonly maxFeePerGas?: bigint | undefined
    readonly maxPriorityFeePerGas?: bigint | undefined
    readonly deploy?: boolean | undefined
    readonly gas?:
      | { readonly call?: bigint; readonly verification?: bigint; readonly preVerification?: bigint }
      | undefined
  } = {}
): Promise<UserOperation> => {
  const { factory, factoryData } = options.deploy === false
    ? { factory: undefined, factoryData: undefined }
    : await account.getFactoryArgs()
  const op = {
    sender: account.address,
    nonce: options.nonce ?? BigInt(0),
    callData: await account.encodeCalls([{ to: call.to, value: call.value ?? BigInt(0), data: call.data ?? "0x" }]),
    callGasLimit: options.gas?.call ?? BigInt(500_000),
    verificationGasLimit: options.gas?.verification ?? BigInt(1_000_000),
    preVerificationGas: options.gas?.preVerification ?? BigInt(100_000),
    maxFeePerGas: options.maxFeePerGas ?? BigInt(0),
    maxPriorityFeePerGas: options.maxPriorityFeePerGas ?? BigInt(0),
    signature: "0x" as Hex,
    ...(version === "0.6"
      ? { initCode: factory === undefined ? "0x" : concat([factory, factoryData!]), paymasterAndData: "0x" }
      : factory === undefined
      ? {}
      : { factory, factoryData })
  } as UserOperation
  return { ...op, signature: await account.signUserOperation({ ...op, chainId } as never) }
}

/** Packs a validity window the way ERC-4337's validation data carries it (`validUntil` 0 means no end). */
export const validity = (window: { readonly validAfter?: bigint; readonly validUntil?: bigint }) =>
  ((window.validAfter ?? BigInt(0)) << BigInt(208)) | ((window.validUntil ?? BigInt(0)) << BigInt(160))

/** Deploys a TestAccount (any signature passes) funded with 10 ether, answering with `validationData`. */
export const deployTestAccount = async (
  client: Client & { readonly account?: unknown },
  validationData = BigInt(0)
) => {
  const hash = await deployContract(client as never, {
    abi: testAccountAbi,
    bytecode: testAccountBytecode,
    args: [validationData],
    value: BigInt(10) ** BigInt(19)
  } as never)
  return (await waitForTransactionReceipt(client, { hash })).contractAddress!
}

/** An unsigned v0.7+ user operation from a TestAccount calling `data` on itself, with fixed generous gas. */
export const testAccountOperation = (
  sender: Address,
  data: Hex,
  options: { readonly nonce?: bigint; readonly maxFeePerGas?: bigint; readonly maxPriorityFeePerGas?: bigint } = {}
): UserOperation =>
  ({
    sender,
    nonce: options.nonce ?? BigInt(0),
    callData: data,
    callGasLimit: BigInt(1_000_000),
    verificationGasLimit: BigInt(500_000),
    preVerificationGas: BigInt(100_000),
    maxFeePerGas: options.maxFeePerGas ?? BigInt(10) ** BigInt(10),
    maxPriorityFeePerGas: options.maxPriorityFeePerGas ?? BigInt(10) ** BigInt(9),
    signature: "0x"
  }) as UserOperation

/** The TestAccount's calls, encoded. */
export const testAccountCalls = {
  needsGas: (minimum: bigint) => encodeFunctionData({ abi: testAccountAbi, functionName: "needsGas", args: [minimum] }),
  refuse: (code: bigint) => encodeFunctionData({ abi: testAccountAbi, functionName: "refuse", args: [code] }),
  emitMarker: (marker: bigint) =>
    encodeFunctionData({ abi: testAccountAbi, functionName: "emitMarker", args: [marker] })
}
