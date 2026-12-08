/**
 * `MockAggregator`'s storage layout, which the `feeds` helpers write directly.
 *
 * | Slot | Content                                                                     |
 * | ---- | --------------------------------------------------------------------------- |
 * | 0    | `int256 answer`                                                             |
 * | 1    | `uint256 updatedAt`                                                         |
 * | 2    | `uint256 startedAt`                                                         |
 * | 3    | `uint80 roundId` (bits 0–79), `uint8 decimals` (80–87), `bool paused` (88)  |
 * | 4    | `string description` (short-string encoding, at most 31 bytes)              |
 *
 * @since 0.0.1
 */
import { type Hex, numberToHex, toBytes, toHex } from "viem"

/**
 * The slots, by field.
 *
 * @since 0.0.1
 */
export const slots = {
  answer: numberToHex(0, { size: 32 }),
  updatedAt: numberToHex(1, { size: 32 }),
  startedAt: numberToHex(2, { size: 32 }),
  round: numberToHex(3, { size: 32 }),
  description: numberToHex(4, { size: 32 })
} as const

const mask80 = (BigInt(1) << BigInt(80)) - BigInt(1)

/**
 * Slot 3 from its fields.
 *
 * @since 0.0.1
 */
export const packRound = (round: { readonly roundId: bigint; readonly decimals: number; readonly paused: boolean }) =>
  (round.roundId & mask80) | (BigInt(round.decimals) << BigInt(80)) |
  ((round.paused ? BigInt(1) : BigInt(0)) << BigInt(88))

/**
 * Slot 3's fields.
 *
 * @since 0.0.1
 */
export const unpackRound = (word: bigint) => ({
  roundId: word & mask80,
  decimals: Number((word >> BigInt(80)) & BigInt(0xff)),
  paused: ((word >> BigInt(88)) & BigInt(1)) === BigInt(1)
})

/**
 * An `int256` as the 32-byte word storage holds (two's complement).
 *
 * @since 0.0.1
 */
export const int256Word = (value: bigint): Hex =>
  numberToHex(value < BigInt(0) ? (BigInt(1) << BigInt(256)) + value : value, { size: 32 })

/**
 * A string of at most 31 bytes in Solidity's short-string encoding: the bytes left-aligned, the length times two in
 * the last byte.
 *
 * @since 0.0.1
 */
export const shortString = (value: string): Hex => {
  const bytes = toBytes(value)
  if (bytes.length > 31) {
    throw new Error(`devnet: a feed description has at most 31 bytes; "${value}" has ${bytes.length}`)
  }
  const word = new Uint8Array(32)
  word.set(bytes)
  word[31] = bytes.length * 2
  return toHex(word)
}
