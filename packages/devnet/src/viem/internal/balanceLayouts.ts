/**
 * @since 0.0.1
 */
import type { Client } from "viem"

import type { Erc20BalanceLocation } from "../actions/findErc20BalanceSlot.ts"
import type { TransportHandle } from "../transport.ts"

const layouts = new WeakMap<object, Map<string, Omit<Erc20BalanceLocation, "slot">>>()

/** @internal */
export const layoutsOf = (client: Client) => {
  const key = (client.transport as { readonly devnet?: TransportHandle }).devnet ?? client.transport
  let map = layouts.get(key)
  if (map === undefined) {
    map = new Map()
    layouts.set(key, map)
  }
  return map
}

/** @internal */
export const forgetLayouts = (handle: TransportHandle): void => {
  layouts.delete(handle)
}
