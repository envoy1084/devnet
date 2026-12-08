/**
 * The data a setup module returns, as it is checked, stored and rehydrated.
 *
 * @since 0.0.1
 */
import { createHash } from "node:crypto"
import { type Abi, type Address, type Client, getContract, type Hash } from "viem"

import { getAbiRegistry } from "../../viem/registry.ts"
import * as ContractRef from "../ContractRef.ts"
import { canonicalValue } from "./fingerprint.ts"

/**
 * A module's data in its stored form: JSON, with bigints as `{ $bigint }`, references as `{ $contract }` and each
 * ABI once, by hash.
 *
 * @internal
 */
export interface Encoded {
  readonly data: unknown
  readonly abis: Readonly<Record<string, Abi>>
}

const isPlainObject = (value: object): boolean => {
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

const describeValue = (value: unknown): string => {
  if (typeof value === "function") return "a function"
  if (typeof value === "symbol") return "a symbol"
  if (typeof value === "number") return `${value}`
  if (value === undefined) return "undefined"
  const name = (value as object).constructor?.name
  return name === undefined ? "an object without a prototype chain" : `a ${name}`
}

/**
 * The first value in `data` that cannot be stored (a function, a symbol, a class instance, `NaN`, `undefined` in an
 * array), as `"<path> is <what>"`; `undefined` when everything is JSON-safe.
 *
 * @internal
 */
export const invalidPath = (value: unknown, path = "data"): string | undefined => {
  if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "bigint") {
    return undefined
  }
  if (typeof value === "number") return Number.isFinite(value) ? undefined : `${path} is ${describeValue(value)}`
  if (ContractRef.isContractRef(value)) return undefined
  if (typeof value !== "object") return `${path} is ${describeValue(value)}`
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index++) {
      const item: unknown = value[index]
      const at = `${path}[${index}]`
      if (item === undefined) return `${at} is undefined`
      const invalid = invalidPath(item, at)
      if (invalid !== undefined) return invalid
    }
    return undefined
  }
  if (!isPlainObject(value)) return `${path} is ${describeValue(value)}`
  for (const [key, field] of Object.entries(value)) {
    if (field === undefined) continue
    const invalid = invalidPath(field, `${path}.${key}`)
    if (invalid !== undefined) return invalid
  }
  return undefined
}

/**
 * The SHA-256 of an ABI's canonical JSON: its key in an `Encoded` table.
 *
 * @internal
 */
export const abiHash = (abi: Abi): string =>
  createHash("sha256").update(JSON.stringify(canonicalValue(abi))).digest("hex")

/**
 * Encodes checked data (see `invalidPath`): object fields that are `undefined` are dropped, as JSON drops them.
 *
 * @internal
 */
export const encode = (data: unknown): Encoded => {
  const abis: Record<string, Abi> = {}
  const walk = (value: unknown): unknown => {
    if (typeof value === "bigint") return { $bigint: value.toString() }
    if (ContractRef.isContractRef(value)) {
      const hash = abiHash(value.abi)
      abis[hash] ??= value.abi
      return {
        $contract: {
          address: value.address,
          label: value.label,
          chainId: value.chainId,
          abi: hash,
          ...(value.codeHash === undefined ? {} : { codeHash: value.codeHash })
        }
      }
    }
    if (typeof value !== "object" || value === null) return value
    if (Array.isArray(value)) return value.map(walk)
    return Object.fromEntries(
      Object.entries(value).filter(([, field]) => field !== undefined).map(([key, field]) => [key, walk(field)])
    )
  }
  return { data: walk(data), abis }
}

interface EncodedContract {
  readonly address: Address
  readonly label: string
  readonly chainId: number
  readonly abi: string
  readonly codeHash?: Hash | undefined
}

const isTagged = <K extends string>(value: object, key: K): value is Record<K, unknown> =>
  Object.keys(value).length === 1 && key in value

/**
 * Decodes stored data back into values and `ContractRef`s.
 *
 * @internal
 */
export const decode = (encoded: Encoded): unknown => {
  const walk = (value: unknown): unknown => {
    if (typeof value !== "object" || value === null) return value
    if (Array.isArray(value)) return value.map(walk)
    if (isTagged(value, "$bigint")) return BigInt(value.$bigint as string)
    if (isTagged(value, "$contract")) {
      const contract = value.$contract as EncodedContract
      const abi = encoded.abis[contract.abi]
      if (abi === undefined) throw new Error(`devnet: the ABI of contract "${contract.label}" is missing from the data`)
      return ContractRef.make({
        label: contract.label,
        abi,
        address: contract.address,
        chainId: contract.chainId,
        codeHash: contract.codeHash
      })
    }
    return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, walk(field)]))
  }
  return walk(encoded.data)
}

/**
 * Every `ContractRef` in decoded data, in the order they appear.
 *
 * @internal
 */
export const contractsIn = (data: unknown): ReadonlyArray<ContractRef.ContractRef> => {
  const found: Array<ContractRef.ContractRef> = []
  const walk = (value: unknown) => {
    if (ContractRef.isContractRef(value)) found.push(value)
    else if (Array.isArray(value)) value.forEach(walk)
    else if (typeof value === "object" && value !== null) Object.values(value).forEach(walk)
  }
  walk(data)
  return found
}

/**
 * Replaces every `ContractRef` in decoded data with a viem contract bound to `client` (one instance per reference),
 * and registers each with the client's ABI registry so traces and reverts name it.
 *
 * @internal
 */
export const rehydrate = (data: unknown, client: Client): {
  readonly data: unknown
  readonly contracts: ReadonlyMap<ContractRef.ContractRef, unknown>
} => {
  const contracts = new Map<ContractRef.ContractRef, unknown>()
  const registry = getAbiRegistry(client)
  const walk = (value: unknown): unknown => {
    if (ContractRef.isContractRef(value)) {
      const existing = contracts.get(value)
      if (existing !== undefined) return existing
      registry.register({ address: value.address, abi: value.abi, label: value.label })
      const contract = Object.assign(
        getContract({ abi: value.abi, address: value.address, client: { public: client, wallet: client } as never }),
        { label: value.label }
      )
      contracts.set(value, contract)
      return contract
    }
    if (typeof value !== "object" || value === null) return value
    if (Array.isArray(value)) return value.map(walk)
    return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, walk(field)]))
  }
  return { data: walk(data), contracts }
}
