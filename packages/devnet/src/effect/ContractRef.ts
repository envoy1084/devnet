/**
 * Contract references: the address, ABI and label of a contract a setup module deployed or adopted.
 *
 * A reference is plain data, so it can sit in a setup module's returned data, be cached with the chain's state and
 * cross a process boundary in a manifest. Where the module's outputs appear (`devnet.app.vault`,
 * `devnet.app.contracts.vault`), every reference is rehydrated into a viem contract instance bound to that chain's
 * client.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type {
  Abi,
  Account,
  Address,
  Chain,
  GetContractReturnType,
  Hash,
  PublicClient,
  Transport,
  WalletClient
} from "viem"

const TypeId = "~devnet/effect/ContractRef"

/**
 * A contract on one chain: its address, ABI, label (unique on the chain) and the hash of its deployed code.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface ContractRef<out abi extends Abi = Abi, out label extends string = string>
  extends Pipeable.Pipeable, Inspectable.Inspectable
{
  readonly [TypeId]: typeof TypeId
  readonly address: Address
  readonly abi: abi
  /** Its name on the chain: the key in `devnet.<chain>.contracts`, and the name revert traces print. */
  readonly label: label
  readonly chainId: number
  /** `keccak256` of the deployed code, checked when cached state is loaded. */
  readonly codeHash: Hash | undefined
}

const Proto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  toJSON(this: ContractRef) {
    return { _id: "ContractRef", label: this.label, address: this.address, chainId: this.chainId }
  }
}

/**
 * Creates a contract reference.
 *
 * **Example** (A reference to a deployed token)
 *
 * ```ts import.meta.vitest
 * import { erc20Abi } from "viem"
 * import { ContractRef } from "devnet/effect"
 *
 * const usdc = ContractRef.make({
 *   label: "USDC",
 *   abi: erc20Abi,
 *   address: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
 *   chainId: 31337
 * })
 *
 * usdc.label // => "USDC"
 * ContractRef.isContractRef(usdc) // => true
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const make = <const abi extends Abi, const label extends string>(params: {
  readonly label: label
  readonly abi: abi
  readonly address: Address
  readonly chainId: number
  readonly codeHash?: Hash | undefined
}): ContractRef<abi, label> =>
  Object.assign(Object.create(Proto), {
    label: params.label,
    abi: params.abi,
    address: params.address,
    chainId: params.chainId,
    codeHash: params.codeHash
  })

/**
 * Checks whether a value is a contract reference.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isContractRef = (u: unknown): u is ContractRef => Predicate.hasProperty(u, TypeId)

/**
 * The clients a rehydrated contract is bound to: the chain's client, which signs with its first dev account, so
 * `write` needs no `account`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Clients {
  readonly public: PublicClient
  readonly wallet: WalletClient<Transport, Chain, Account>
}

/**
 * A rehydrated contract: viem's contract instance (`read`, `write`, `simulate`, …) with its label.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Contract<abi extends Abi, label extends string = string> =
  & GetContractReturnType<abi, Clients, Address>
  & { readonly label: label }

/**
 * A module's data as its outputs show it: every `ContractRef` replaced by its viem contract instance, arrays and
 * records walked, other values unchanged.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Rehydrated<T> = T extends ContractRef<infer abi, infer label> ? Contract<abi, label>
  : T extends string | number | boolean | bigint | null | undefined ? T
  : T extends ReadonlyArray<infer E> ? ReadonlyArray<Rehydrated<E>>
  : { readonly [K in keyof T]: Rehydrated<T[K]> }

/**
 * The references anywhere in a module's data, as a union.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type In<T, Depth extends ReadonlyArray<0> = []> = Depth["length"] extends 6 ? never
  : T extends ContractRef<Abi, string> ? T
  : T extends string | number | boolean | bigint | null | undefined ? never
  : T extends ReadonlyArray<infer E> ? In<E, [...Depth, 0]>
  : { readonly [K in keyof T]-?: In<T[K], [...Depth, 0]> }[keyof T]
