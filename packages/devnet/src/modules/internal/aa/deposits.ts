/**
 * EntryPoint deposits as storage, so a deposit can be raised without a transaction or a block.
 *
 * Every EntryPoint version declares `mapping(address => DepositInfo) deposits` as the first state variable of its
 * first stateful base (`StakeManager`), so it is slot 0. v0.6 packs `uint112 deposit` with `bool staked` and
 * `uint112 stake` in the struct's first word; v0.7 and later give `deposit` the whole first word. Raising a deposit
 * also raises the EntryPoint's ether balance by the same amount, so the sum of deposits never exceeds it.
 *
 * @since 0.0.1
 */
import { type Address, type Client, encodeAbiParameters, type Hex, hexToBigInt, keccak256, numberToHex } from "viem"
import { getBalance } from "viem/actions"

import { request } from "../../../viem/internal/request.ts"
import type { EntryPointVersion } from "./catalogue.ts"

const depositMask = (BigInt(1) << BigInt(112)) - BigInt(1)

/**
 * The storage slot of `deposits[account]`'s first word: the mapping's slot (0) hashed with the key.
 *
 * @internal
 */
export const depositSlot = (account: Address): Hex =>
  keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [account, BigInt(0)]))

/**
 * The deposit in a first word of `DepositInfo`.
 *
 * @internal
 */
export const depositOf = (version: EntryPointVersion, word: bigint): bigint =>
  version === "0.6" ? word & depositMask : word

/**
 * A first word of `DepositInfo` with its deposit replaced and its other fields kept.
 *
 * @internal
 */
export const withDeposit = (version: EntryPointVersion, word: bigint, deposit: bigint): bigint =>
  version === "0.6" ? (word & ~depositMask) | (deposit & depositMask) : deposit

/**
 * Raises `account`'s deposit on `entryPoint` to `amount` when it is below `threshold` (`amount` by default), writing
 * storage and the EntryPoint's balance; returns the amount added (0 when the deposit was high enough).
 *
 * @internal
 */
export const topUp = async (
  client: Client,
  params: {
    readonly entryPoint: Address
    readonly version: EntryPointVersion
    readonly account: Address
    readonly amount: bigint
    readonly threshold?: bigint | undefined
  }
): Promise<bigint> => {
  const slot = depositSlot(params.account)
  const word = hexToBigInt(await request<Hex>(client, "eth_getStorageAt", [params.entryPoint, slot, "latest"]))
  const current = depositOf(params.version, word)
  if (current >= (params.threshold ?? params.amount) || current >= params.amount) return BigInt(0)
  const added = params.amount - current
  const balance = await getBalance(client, { address: params.entryPoint })
  await request(client, "anvil_setStorageAt", [
    params.entryPoint,
    slot,
    numberToHex(withDeposit(params.version, word, params.amount), { size: 32 })
  ])
  await request(client, "anvil_setBalance", [params.entryPoint, numberToHex(balance + added)])
  return added
}
