/**
 * Giving an address an exact ERC-20 balance, without a transaction.
 *
 * @stability unstable
 * @since 0.0.1
 */
import { type Address, type Client, encodeFunctionData, erc20Abi, hexToBigInt } from "viem"
import { getStorageAt, readContract } from "viem/actions"

import { FundingFailedError } from "../errors.ts"
import { layoutsOf } from "../internal/balanceLayouts.ts"
import { request } from "../internal/request.ts"
import { dealErc20 } from "./balances.ts"
import {
  balanceSlotOf,
  type Erc20BalanceLocation,
  findErc20BalanceSlot,
  probeBalanceSlot,
  word
} from "./findErc20BalanceSlot.ts"

/**
 * How `fundErc20` set the balance.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type FundingStrategy = "cached" | "anvil_dealERC20" | "slot" | "mint"

const balanceOf = (client: Client, token: Address, holder: Address) =>
  readContract(client, { address: token, abi: erc20Abi, functionName: "balanceOf", args: [holder] })

// Writes the balance into its word, keeping the bits above it when the word is packed.
const write = async (client: Client, location: Omit<Erc20BalanceLocation, "slot">, holder: Address, amount: bigint) => {
  const slot = balanceSlotOf(location.layout, holder)
  let value = amount
  if (location.bits !== undefined) {
    const mask = (BigInt(1) << BigInt(location.bits)) - BigInt(1)
    const current = hexToBigInt((await getStorageAt(client, { address: location.address, slot })) ?? "0x0")
    value = (current & ~mask) | (amount & mask)
  }
  await request(client, "anvil_setStorageAt", [location.address, slot, word(value)])
}

/**
 * Sets `to`'s balance of `token` to exactly `amount`, without a transaction or a block.
 *
 * **Details**
 *
 * Strategies, in order, each verified with `balanceOf`: the layout found earlier for this token; devnet's own slot
 * discovery (`findErc20BalanceSlot`), which handles Vyper's mapping order, proxies and packed balances, keeping the
 * other bits of a packed word; anvil's `anvil_dealERC20`; and finally `mint`, when given, for tokens with no balance
 * word (rebasing shares).
 *
 * **Gotchas**
 *
 * `totalSupply` is not changed by a slot write.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function fundErc20(client: Client, parameters: {
  readonly token: Address
  readonly to: Address
  readonly amount: bigint
  /** Mints exactly `amount` to `to`: the last resort. */
  readonly mint?: ((amount: bigint) => Promise<unknown>) | undefined
}): Promise<{ readonly strategy: FundingStrategy }> {
  const { amount, to, token } = parameters
  const key = token.toLowerCase()
  const funded = async () => (await balanceOf(client, token, to).catch(() => undefined)) === amount
  const tried: Array<FundingStrategy> = []

  const cached = layoutsOf(client).get(key)
  if (cached !== undefined) {
    tried.push("cached")
    // A revert or proxy upgrade can put a different layout at the same address. Probe before writing.
    const data = encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [to] })
    const slot = balanceSlotOf(cached.layout, to)
    const match = await probeBalanceSlot(client, token, data, cached.address, slot)
    if (match !== undefined && match.bits === cached.bits) {
      await write(client, cached, to, amount)
      if (await funded()) return { strategy: "cached" }
    }
    layoutsOf(client).delete(key)
  }

  // Discovery before anvil's deal: anvil writes the whole word, which would wipe the other bits of a packed balance.
  tried.push("slot")
  const location = await findErc20BalanceSlot(client, { token, holder: to })
  if (location !== undefined) {
    await write(client, location, to, amount)
    if (await funded()) {
      if (location.layout.kind === "mapping") layoutsOf(client).set(key, location)
      return { strategy: "slot" }
    }
  }

  tried.push("anvil_dealERC20")
  const dealt = await dealErc20(client, { token, to, amount }).then(() => true, () => false)
  if (dealt && await funded()) return { strategy: "anvil_dealERC20" }

  if (parameters.mint !== undefined) {
    tried.push("mint")
    const current = await balanceOf(client, token, to)
    if (current < amount) await parameters.mint(amount - current)
    if (await funded()) return { strategy: "mint" }
  }
  throw new FundingFailedError({ token, holder: to, tried })
}
