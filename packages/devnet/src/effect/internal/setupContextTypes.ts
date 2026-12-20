/**
 * The contexts a setup module's `setup` and `expose` receive.
 *
 * @since 0.0.1
 */
import type * as Effect from "effect/Effect"
import type { Abi, Address, ContractConstructorArgs, ContractFunctionArgs, ContractFunctionName, Hex } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import type { SendParameters, SendReturnType } from "../../viem/actions/send.ts"
import type { DevnetClient } from "../../viem/client.ts"
import type { ContractRef } from "../ContractRef.ts"
import type { DevnetError } from "../DevnetError.ts"
import type { Span } from "./chainClock.ts"
import type { FamilyName } from "./chainConfig.ts"

/**
 * A compiled contract: its ABI and creation bytecode, as a Foundry or Hardhat artifact has them.
 *
 * @since 0.0.1
 */
export interface Artifact<abi extends Abi = Abi> {
  readonly abi: abi
  readonly bytecode: Hex
}

/**
 * A value hashed into a module's cache key when it is declared: an artifact, a file, the files of a directory, or a
 * plain value. A directory is hashed by the relative path and contents of every file `include` matches (globs
 * relative to it, every file by default), so adding, removing or editing one rebuilds the module.
 *
 * @since 0.0.1
 */
export type Input =
  | Artifact
  | { readonly path: string }
  | { readonly directory: string; readonly include?: ReadonlyArray<string> | undefined }
  | { readonly value: unknown }

/**
 * The parameters of `deploy`: a label, the contract (an artifact, or `abi` and `bytecode`), its constructor
 * arguments, the CREATE2 salt (derived from the module and label by default; `"none"` deploys with CREATE, from
 * `account` or else the module's deployer) and the ether it receives.
 *
 * @since 0.0.1
 */
export type DeployParams<abi extends Abi, label extends string> =
  & {
    readonly label: label
    readonly args?: ContractConstructorArgs<abi> | undefined
    readonly value?: bigint | undefined
  }
  & (
    | { readonly salt?: Hex | undefined; readonly account?: undefined }
    | {
      readonly salt: "none"
      /** The key the CREATE is sent from, for a constructor that stores `msg.sender`; its nonce moves. */
      readonly account?: PrivateKeyAccount | undefined
    }
  )
  & (
    | { readonly abi: abi; readonly bytecode: Hex; readonly artifact?: undefined }
    | { readonly artifact: Artifact<abi>; readonly abi?: undefined; readonly bytecode?: undefined }
  )

type Writable<abi extends Abi> = ContractFunctionName<abi, "nonpayable" | "payable">

/**
 * Where a module runs: the chain's name, id and family, and whether it is a fork.
 *
 * @since 0.0.1
 */
export interface SetupChain {
  readonly name: string
  readonly chainId: number
  readonly family: FamilyName
  readonly forked: boolean
}

/**
 * The accounts of a module: its own deployer, funded before setup, and the chain's dev accounts.
 *
 * @since 0.0.1
 */
export interface ModuleAccounts {
  /** The module's own key, `keccak256("devnet/deployer/<module>")`: CREATE deploys and default sends use it. */
  readonly deployer: PrivateKeyAccount
  /** The chain's dev accounts. Tests send from them; a setup that sends from them changes their nonces. */
  readonly dev: ReadonlyArray<PrivateKeyAccount>
}

/**
 * The context of a Promise `setup`: deterministic deploys, sends serialised per sender, chain time and recorded
 * inputs, all on one chain.
 *
 * @since 0.0.1
 */
export interface ModuleContext<Modules> {
  readonly chain: SetupChain
  readonly client: DevnetClient
  readonly accounts: ModuleAccounts & {
    /** A key of the module's own for `label` (`keccak256("devnet/account/<module>/<label>")`), funded. */
    readonly derive: (label: string) => Promise<PrivateKeyAccount>
  }
  /** The outputs of the modules it depends on, on this chain. */
  readonly modules: Modules
  /** Deploys a contract, at an address that depends only on the module, the label and the code. */
  readonly deploy: <const abi extends Abi, const label extends string>(
    params: DeployParams<abi, label>
  ) => Promise<ContractRef<abi, label>>
  /** Writes runtime code at a fixed address (`anvil_setCode`), for canonical singletons. */
  readonly etch: <const abi extends Abi, const label extends string>(params: {
    readonly label: label
    readonly abi: abi
    readonly address: Address
    readonly code: Hex
  }) => Promise<ContractRef<abi, label>>
  /** Adopts a contract that already has code (on a fork, say); fails with `DeployFailed` when there is no code. */
  readonly at: <const abi extends Abi, const label extends string>(params: {
    readonly label: label
    readonly abi: abi
    readonly address: Address
  }) => Promise<ContractRef<abi, label>>
  /** Sends a transaction (from the deployer by default) and waits for its receipt. */
  readonly send: (request: SendParameters) => Promise<SendReturnType>
  /** Calls a contract function in a transaction (from the deployer by default). */
  readonly write: <const abi extends Abi, const fn extends Writable<abi>>(
    contract: ContractRef<abi>,
    functionName: fn,
    args: ContractFunctionArgs<abi, "nonpayable" | "payable", fn>,
    options?: { readonly account?: PrivateKeyAccount | undefined; readonly value?: bigint | undefined }
  ) => Promise<SendReturnType>
  readonly mine: (params?: { readonly blocks?: number | undefined }) => Promise<void>
  /** This chain's time; `advance` mines one block that much later. */
  readonly clock: {
    readonly now: () => Promise<bigint>
    readonly advance: (by: Span) => Promise<void>
  }
  /** Loads compiled contracts; the files read become part of the module's cache key. */
  readonly artifact: {
    readonly foundry: <const abi extends Abi = Abi>(params: {
      readonly contract: string
      readonly out?: string | undefined
      readonly abi?: abi | undefined
    }) => Promise<Artifact<abi>>
    readonly hardhat: <const abi extends Abi = Abi>(params: {
      readonly contract: string
      readonly artifacts?: string | undefined
      readonly abi?: abi | undefined
    }) => Promise<Artifact<abi>>
  }
  /** Reads a file; its hash becomes part of the module's cache key. */
  readonly readFile: (path: string) => Promise<Uint8Array>
  /** Records a value setup depends on (an environment value, remote data) in the module's cache key. */
  readonly input: (name: string, value: unknown) => void
  readonly log: (message: string) => void
  /** Aborted when the devnet stops while setup runs. */
  readonly signal: AbortSignal
}

/**
 * The context of an Effect `setup`: `ModuleContext` with effects instead of Promises.
 *
 * @since 0.0.1
 */
export interface SetupContext<Modules> {
  readonly chain: SetupChain
  readonly client: DevnetClient
  readonly accounts: ModuleAccounts & {
    readonly derive: (label: string) => Effect.Effect<PrivateKeyAccount, DevnetError>
  }
  readonly modules: Modules
  readonly deploy: <const abi extends Abi, const label extends string>(
    params: DeployParams<abi, label>
  ) => Effect.Effect<ContractRef<abi, label>, DevnetError>
  readonly etch: <const abi extends Abi, const label extends string>(params: {
    readonly label: label
    readonly abi: abi
    readonly address: Address
    readonly code: Hex
  }) => Effect.Effect<ContractRef<abi, label>, DevnetError>
  readonly at: <const abi extends Abi, const label extends string>(params: {
    readonly label: label
    readonly abi: abi
    readonly address: Address
  }) => Effect.Effect<ContractRef<abi, label>, DevnetError>
  readonly send: (request: SendParameters) => Effect.Effect<SendReturnType, DevnetError>
  readonly write: <const abi extends Abi, const fn extends Writable<abi>>(
    contract: ContractRef<abi>,
    functionName: fn,
    args: ContractFunctionArgs<abi, "nonpayable" | "payable", fn>,
    options?: { readonly account?: PrivateKeyAccount | undefined; readonly value?: bigint | undefined }
  ) => Effect.Effect<SendReturnType, DevnetError>
  readonly mine: (params?: { readonly blocks?: number | undefined }) => Effect.Effect<void, DevnetError>
  readonly clock: {
    readonly now: Effect.Effect<bigint, DevnetError>
    readonly advance: (by: Span) => Effect.Effect<void, DevnetError>
  }
  readonly artifact: {
    readonly foundry: <const abi extends Abi = Abi>(params: {
      readonly contract: string
      readonly out?: string | undefined
      readonly abi?: abi | undefined
    }) => Effect.Effect<Artifact<abi>, DevnetError>
    readonly hardhat: <const abi extends Abi = Abi>(params: {
      readonly contract: string
      readonly artifacts?: string | undefined
      readonly abi?: abi | undefined
    }) => Effect.Effect<Artifact<abi>, DevnetError>
  }
  readonly readFile: (path: string) => Effect.Effect<Uint8Array, DevnetError>
  readonly input: (name: string, value: unknown) => Effect.Effect<void>
}

/**
 * The context of `expose`: the chain, its client, the module's accounts and its dependencies' outputs. It runs in
 * every process that uses the devnet, so it reads and never writes.
 *
 * @since 0.0.1
 */
export interface ExposeContext<Modules> {
  readonly chain: SetupChain
  readonly client: DevnetClient
  readonly accounts: ModuleAccounts
  readonly modules: Modules
}
