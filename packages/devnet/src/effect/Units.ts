/**
 * Units for anvil options, as branded numbers.
 *
 * anvil mixes units across its flags: `--block-time` takes seconds and allows fractions, `--timeout` takes
 * milliseconds, `--balance` takes whole ether and `--gas-price` takes wei. The brands make each option ask for its
 * unit, so a value in the wrong unit is a type error rather than a chain that runs a thousand times too slow.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Brand from "effect/Brand"
import * as Schema from "effect/Schema"

/**
 * A positive, finite number of seconds; fractions are allowed where anvil accepts them.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Seconds = Brand.Branded<number, "Seconds">

/**
 * Brands a number as `Seconds`, throwing when it is not finite and positive.
 *
 * **Example** (Seconds for interval mining)
 *
 * ```ts import.meta.vitest
 * import { Units } from "devnet/effect"
 *
 * Units.Seconds(2) // => 2
 * Units.Seconds.is(0) // => false
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const Seconds: Brand.Constructor<Seconds> = Brand.check<Seconds>(Schema.isFinite(), Schema.isGreaterThan(0))

/**
 * A whole, non-negative number of milliseconds.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Millis = Brand.Branded<number, "Millis">

/**
 * Brands a number as `Millis`, throwing when it is not a non-negative integer.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const Millis: Brand.Constructor<Millis> = Brand.check<Millis>(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0))

/**
 * A whole amount of ether, from 0 to 2^64 − 1, as anvil's `--balance` and `--fund-accounts` parse it.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Ether = Brand.Branded<bigint, "Ether">

const u64Limit = BigInt(2) ** BigInt(64)

/**
 * Brands a bigint as `Ether`, throwing when it is negative or does not fit in 64 bits.
 *
 * **Example** (Funding dev accounts)
 *
 * ```ts import.meta.vitest
 * import { Units } from "devnet/effect"
 *
 * Units.Ether.is(BigInt(1_000_000)) // => true
 * Units.Ether.is(BigInt(2) ** BigInt(64)) // => false
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const Ether: Brand.Constructor<Ether> = Brand.check<Ether>(
  Schema.isGreaterThanOrEqualToBigInt(BigInt(0)),
  Schema.isLessThanBigInt(u64Limit)
)

/**
 * A non-negative amount of wei.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Wei = Brand.Branded<bigint, "Wei">

/**
 * Brands a bigint as `Wei`, throwing when it is negative.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const Wei: Brand.Constructor<Wei> = Brand.check<Wei>(Schema.isGreaterThanOrEqualToBigInt(BigInt(0)))
