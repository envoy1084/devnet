/**
 * Writing a captured prestate into a chain: code, storage and nonces (balances on request), without transactions.
 *
 * @since 0.0.1
 */
import { type Client, numberToHex } from "viem"

import { request } from "../../../viem/internal/request.ts"
import type { Prestate } from "./prestate.ts"

/**
 * Writes `prestate` to the chain of `client`, at most `concurrency` writes at a time, and counts what it wrote.
 *
 * @since 0.0.1
 */
export const copy = async (
  client: Client,
  prestate: Prestate,
  options: { readonly balances: boolean; readonly nonces: boolean; readonly concurrency?: number | undefined }
): Promise<{ readonly accounts: number; readonly slots: number }> => {
  const writes: Array<() => Promise<unknown>> = []
  let slots = 0
  for (const [address, account] of prestate) {
    if (account.code !== undefined && account.code !== "0x") {
      writes.push(() => request(client, "anvil_setCode", [address, account.code]))
    }
    for (const [slot, value] of account.storage) {
      slots++
      writes.push(() => request(client, "anvil_setStorageAt", [address, slot, value]))
    }
    if (options.nonces && account.nonce !== undefined && account.nonce > 0) {
      writes.push(() => request(client, "anvil_setNonce", [address, numberToHex(account.nonce!)]))
    }
    if (options.balances && account.balance !== undefined) {
      writes.push(() => request(client, "anvil_setBalance", [address, account.balance]))
    }
  }
  const size = options.concurrency ?? 64
  for (let index = 0; index < writes.length; index += size) {
    await Promise.all(writes.slice(index, index + size).map((write) => write()))
  }
  return { accounts: prestate.size, slots }
}
