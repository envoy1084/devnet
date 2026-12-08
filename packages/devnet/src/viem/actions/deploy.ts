/**
 * Deploying artifacts: a plain deploy, a CREATE2 deploy through the deterministic deployer, the address either gives,
 * and etching runtime code. Every deployed or etched contract is registered under its label in the chain's ABI
 * registry, so traces and reverts name it.
 *
 * @stability unstable
 * @since 0.0.1
 */
import {
  type Abi,
  type Account,
  type Address,
  type Chain,
  type Client,
  concat,
  type ContractConstructorArgs,
  encodeDeployData,
  getContract,
  getContractAddress,
  type GetContractReturnType,
  type Hash,
  type Hex,
  type TransactionReceipt,
  type Transport
} from "viem"

import { type Artifact, isLinked, type Libraries, linkBytecode } from "../artifact.ts"
import { DeployError, UnlinkedBytecodeError } from "../errors.ts"
import { request } from "../internal/request.ts"
import { getAbiRegistry } from "../registry.ts"
import { send } from "./send.ts"

/**
 * Arachnid's deterministic deployment proxy, which anvil installs on fresh chains.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const deterministicDeployer: Address = "0x4e59b44847b379578588920ca78fbf26c0b4956c"

// `args` is required exactly when a known constructor takes arguments; with an unknown ABI it is optional.
type ArgsOf<abi extends Abi> = Abi extends abi ? { readonly args?: ReadonlyArray<unknown> | undefined }
  : [Extract<abi[number], { readonly type: "constructor" }>] extends [never]
    ? { readonly args?: readonly [] | undefined }
  : ContractConstructorArgs<abi> extends readonly [] ? { readonly args?: readonly [] | undefined }
  : { readonly args: ContractConstructorArgs<abi> }

/**
 * The parameters of `deployArtifact`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type DeployArtifactParameters<abi extends Abi> =
  & {
    readonly artifact: Artifact<abi>
    readonly libraries?: Libraries | undefined
    /** Deploy through the deterministic deployer with this salt (see `deterministicDeploy`). */
    readonly salt?: Hex | undefined
    /** The name traces and reverts use; the artifact's contract name by default. */
    readonly label?: string | undefined
    readonly account?: Account | Address | undefined
    readonly value?: bigint | undefined
    readonly gas?: bigint | undefined
  }
  & ArgsOf<abi>

/**
 * A deployed contract: its address, the transaction (none when a CREATE2 deploy found it already there) and a viem
 * contract instance on the client.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface DeployArtifactReturnType<abi extends Abi, client extends Client> {
  readonly address: Address
  /** The artifact's ABI, so the result can stand for the contract in assertions. */
  readonly abi: abi
  readonly hash: Hash | undefined
  readonly receipt: TransactionReceipt | undefined
  readonly contract: GetContractReturnType<abi, client>
}

const linked = (artifact: Artifact, libraries: Libraries | undefined, runtime = false): Hex => {
  const code = runtime ? artifact.deployedBytecode! : artifact.bytecode
  const result = linkBytecode(code, runtime ? artifact.deployedLinkReferences : artifact.linkReferences, libraries)
  if (!isLinked(result)) throw new UnlinkedBytecodeError({ missing: ["(unreferenced placeholder)"] })
  return result
}

const initCodeOf = (
  artifact: Artifact,
  args: ReadonlyArray<unknown> | undefined,
  libraries: Libraries | undefined
): Hex =>
  encodeDeployData({ abi: artifact.abi, bytecode: linked(artifact, libraries), args: (args ?? []) as never } as never)

const register = (client: Client, address: Address, artifact: Artifact, label: string | undefined) =>
  getAbiRegistry(client).register({ address, abi: artifact.abi, label: label ?? artifact.contractName })

const hasCode = async (client: Client, address: Address) =>
  (await request<Hex>(client, "eth_getCode", [address, "latest"])) !== "0x"

/**
 * The address a deploy gives: CREATE2 through a deployer (the deterministic deployer by default) with a salt, or
 * CREATE from an account at a nonce.
 *
 * **Example** (The CREATE address of an account's first deploy)
 *
 * ```ts import.meta.vitest
 * import { predictAddress } from "devnet/viem"
 *
 * const address = predictAddress({
 *   kind: "create",
 *   from: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
 *   nonce: BigInt(0)
 * })
 * address // => "0x5FbDB2315678afecb367f032d93F642f64180aa3"
 * ```
 *
 * @stability unstable
 * @category utils
 * @since 0.0.1
 */
export const predictAddress = (
  parameters:
    | {
      readonly kind?: "create2" | undefined
      readonly artifact: Artifact
      readonly args?: ReadonlyArray<unknown> | undefined
      readonly salt: Hex
      readonly deployer?: Address | undefined
      readonly libraries?: Libraries | undefined
    }
    | { readonly kind: "create"; readonly from: Address; readonly nonce: bigint }
): Address =>
  parameters.kind === "create"
    ? getContractAddress({ from: parameters.from, nonce: parameters.nonce })
    : getContractAddress({
      opcode: "CREATE2",
      from: parameters.deployer ?? deterministicDeployer,
      salt: parameters.salt,
      bytecode: initCodeOf(parameters.artifact, parameters.args, parameters.libraries)
    })

/**
 * Deploys an artifact through the deterministic deployer: the address depends only on the deployer, the salt and the
 * init code, so it is the same on every chain. Code already there is kept (`deployed: false`), which makes it
 * idempotent on forks and loaded states. Fails with `DeployError` when the deployer is missing or no code appears.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function deterministicDeploy<const abi extends Abi>(
  client: Client,
  parameters: {
    readonly artifact: Artifact<abi>
    readonly args?: ContractConstructorArgs<abi> | undefined
    readonly salt: Hex
    readonly deployer?: Address | undefined
    readonly libraries?: Libraries | undefined
    readonly label?: string | undefined
    readonly account?: Account | Address | undefined
    readonly gas?: bigint | undefined
  }
): Promise<{ readonly address: Address; readonly deployed: boolean; readonly hash: Hash | undefined }> {
  const deployer = parameters.deployer ?? deterministicDeployer
  const initCode = initCodeOf(parameters.artifact, parameters.args as ReadonlyArray<unknown>, parameters.libraries)
  const address = getContractAddress({ opcode: "CREATE2", from: deployer, salt: parameters.salt, bytecode: initCode })
  register(client, address, parameters.artifact, parameters.label)
  if (await hasCode(client, address)) return { address, deployed: false, hash: undefined }
  if (!(await hasCode(client, deployer))) {
    throw new DeployError({
      kind: "DeployerMissing",
      address: deployer,
      message: `The deterministic deployer ${deployer} has no code on this chain.`,
      hint: "anvil installs it unless --disable-default-create2-deployer; on a fork it must exist upstream."
    })
  }
  const { hash } = await send(client, {
    account: parameters.account,
    to: deployer,
    data: concat([parameters.salt, initCode]),
    gas: parameters.gas
  })
  if (!(await hasCode(client, address))) {
    throw new DeployError({ kind: "NoCode", address, message: `The CREATE2 deploy left no code at ${address}.` })
  }
  return { address, deployed: true, hash }
}

/**
 * Deploys an artifact, linking `libraries` first, and returns a viem contract instance. With `salt`, it deploys
 * through the deterministic deployer instead. A reverting constructor rejects with the revert decoded.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function deployArtifact<
  const abi extends Abi,
  chain extends Chain | undefined,
  account extends Account | undefined
>(
  client: Client<Transport, chain, account>,
  parameters: DeployArtifactParameters<abi>
): Promise<DeployArtifactReturnType<abi, Client<Transport, chain, account>>> {
  const { artifact, label, libraries } = parameters
  const args = (parameters as { readonly args?: ReadonlyArray<unknown> }).args
  if (parameters.salt !== undefined) {
    const { address, hash } = await deterministicDeploy(client, {
      artifact,
      args: args as never,
      salt: parameters.salt,
      libraries,
      label,
      account: parameters.account,
      gas: parameters.gas
    })
    return {
      address,
      abi: artifact.abi,
      hash,
      receipt: undefined,
      contract: getContract({ address, abi: artifact.abi, client })
    }
  }
  const { hash, receipt } = await send(client, {
    account: parameters.account,
    data: initCodeOf(artifact, args, libraries),
    value: parameters.value,
    gas: parameters.gas
  })
  const address = receipt.contractAddress!
  register(client, address, artifact, label)
  return { address, abi: artifact.abi, hash, receipt, contract: getContract({ address, abi: artifact.abi, client }) }
}

/**
 * Writes an artifact's runtime code (linked) at an address without running its constructor: no transaction, no
 * block. An artifact with immutables is refused (the constructor would set them) unless `immutables: "zero"`, which
 * keeps them zero.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function etchArtifact(
  client: Client,
  parameters: {
    readonly address: Address
    readonly artifact: Artifact
    readonly libraries?: Libraries | undefined
    readonly immutables?: "reject" | "zero" | undefined
    readonly label?: string | undefined
  }
): Promise<void> {
  const { address, artifact } = parameters
  if (artifact.deployedBytecode === undefined || artifact.deployedBytecode === "0x") {
    throw new DeployError({ kind: "NoRuntimeCode", address, message: "The artifact has no runtime bytecode to etch." })
  }
  const immutables = Object.keys(artifact.immutableReferences ?? {})
  if (immutables.length > 0 && parameters.immutables !== "zero") {
    throw new DeployError({
      kind: "Immutables",
      address,
      message: `${artifact.contractName ?? "The artifact"} has immutables its constructor sets, which etching skips.`,
      hint: "Deploy it instead, or pass immutables: \"zero\" to etch them as zero."
    })
  }
  await request(client, "anvil_setCode", [address, linked(artifact, parameters.libraries, true)])
  register(client, address, artifact, parameters.label)
}

/**
 * Names an address in the chain's ABI registry, with its ABI when given, so traces, logs and reverts that touch it are
 * decoded and labelled.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function label(
  client: Client,
  parameters: { readonly address: Address; readonly label: string; readonly abi?: Abi | undefined }
): void {
  const registry = getAbiRegistry(client)
  if (parameters.abi === undefined) registry.label({ address: parameters.address, label: parameters.label })
  else registry.register({ address: parameters.address, abi: parameters.abi, label: parameters.label })
}
