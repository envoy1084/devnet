/**
 * Solady ERC20's storage slots, which `MockERC20` uses: seeded hashes instead of Solidity mappings.
 *
 * @since 0.0.1
 */
import { type Address, encodePacked, type Hex, keccak256, numberToHex } from "viem"

const balanceSeed = BigInt(0x87a211a2)
const allowanceSeed = BigInt(0x7f5e9f20)

/**
 * `totalSupply`'s slot.
 *
 * @since 0.0.1
 */
export const totalSupplySlot: Hex = numberToHex(BigInt("0x05345cdf77eb68f44c"), { size: 32 })

/**
 * An owner's balance slot: `keccak256(owner ‖ uint96(seed))`.
 *
 * @since 0.0.1
 */
export const balanceSlot = (owner: Address): Hex => keccak256(encodePacked(["address", "uint96"], [owner, balanceSeed]))

/**
 * The slot of the allowance `owner` gives `spender`: `keccak256(owner ‖ uint96(seed) ‖ spender)`.
 *
 * @since 0.0.1
 */
export const allowanceSlot = (owner: Address, spender: Address): Hex =>
  keccak256(encodePacked(["address", "uint96", "address"], [owner, allowanceSeed, spender]))
