/**
 * The next block's environment and the chain id.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { Client, Hex } from "viem"

import { request } from "../internal/request.ts"

/**
 * Sets `block.prevrandao` of the next block.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function setNextBlockPrevRandao(client: Client, parameters: { readonly value: Hex }): Promise<void> {
  return request(client, "anvil_setNextBlockPrevRandao", [parameters.value])
}

/**
 * Sets the parent beacon block root of the next block.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function setNextBlockParentBeaconBlockRoot(client: Client, parameters: { readonly root: Hex }): Promise<void> {
  return request(client, "anvil_setNextBlockParentBeaconBlockRoot", [parameters.root])
}

/**
 * Changes the node's chain id.
 *
 * **Gotchas**
 *
 * The client's `chain.id` does not change; transactions signed for the old id are rejected.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function setChainId(client: Client, parameters: { readonly id: number }): Promise<void> {
  return request(client, "anvil_setChainId", [parameters.id])
}
