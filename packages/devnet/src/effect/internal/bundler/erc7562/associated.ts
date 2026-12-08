/**
 * ERC-7562's associated storage: a slot is associated with address `A` when it is `A` itself, or `keccak256(A || x)
 * + n` with `n` from 0 to 128 (a mapping or nested mapping keyed by `A`, and the struct fields after it). The bases
 * come from the `KECCAK256` inputs the collector recorded.
 *
 * @since 0.0.1
 */
import { type Hex, keccak256 } from "viem"

/**
 * The keccak bases per address (lowercase), from the inputs whose first word is an address.
 *
 * @internal
 */
export type AssociatedBases = ReadonlyMap<string, ReadonlyArray<bigint>>

const addressLimit = BigInt(1) << BigInt(160)
const maxOffset = BigInt(128)

/**
 * Indexes `keccak` inputs by the address in their first word.
 *
 * @internal
 */
export const associatedBases = (keccak: ReadonlyArray<Hex>): AssociatedBases => {
  const bases = new Map<string, Array<bigint>>()
  for (const input of keccak) {
    const word = BigInt(input.slice(0, 66))
    if (word >= addressLimit) continue
    const address = `0x${word.toString(16).padStart(40, "0")}`
    const list = bases.get(address) ?? []
    list.push(BigInt(keccak256(input)))
    bases.set(address, list)
  }
  return bases
}

/**
 * Whether `slot` is associated with `address`.
 *
 * @internal
 */
export const isAssociated = (bases: AssociatedBases, slot: Hex, address: Hex): boolean => {
  const value = BigInt(slot)
  if (value === BigInt(address)) return true
  return (bases.get(address.toLowerCase()) ?? []).some((base) => value >= base && value - base <= maxOffset)
}
