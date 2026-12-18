/**
 * Impersonation: send transactions from any address without its key.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { Address, Client, Hex, JsonRpcAccount } from "viem"

import { request } from "../internal/request.ts"
import type { TransportHandle } from "../transport.ts"

/**
 * An impersonated address, usable as `account`. Disposing it (`await using`) stops the impersonation once no other
 * impersonation of the same address is active.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ImpersonatedAccount = JsonRpcAccount & AsyncDisposable & { readonly stop: () => Promise<void> }

const counters = new WeakMap<object, Map<string, number>>()
const starts = new WeakMap<Map<string, number>, Map<string, Promise<void>>>()

// Per node: the devnet transport's handle when there is one, else the transport itself.
const countersOf = (client: Client): Map<string, number> => {
  const handle = (client.transport as { readonly devnet?: TransportHandle }).devnet
  if (handle !== undefined) return handle.impersonations
  let map = counters.get(client.transport)
  if (map === undefined) {
    map = new Map()
    counters.set(client.transport, map)
  }
  return map
}

/**
 * Impersonates an address: transactions from it are signed by the node.
 *
 * **Details**
 *
 * Impersonations of one address are counted, so nested ones stop only when the outermost is disposed. Unlike
 * Foundry's `prank`, the impersonated address is a real sender: it is `tx.origin` too, and pays the gas.
 *
 * **Example** (Sending from a keyless address)
 *
 * ```ts
 * import { impersonate } from "devnet/viem"
 *
 * await using whale = await impersonate(client, { address: "0x…" })
 * await client.sendTransaction({ account: whale, to: "0x…", value: 1n })
 * ```
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function impersonate(
  client: Client,
  parameters: { readonly address: Address }
): Promise<ImpersonatedAccount> {
  const key = parameters.address.toLowerCase()
  const active = countersOf(client)
  let sessions = starts.get(active)
  if (sessions === undefined) {
    sessions = new Map()
    starts.set(active, sessions)
  }
  // Overlapping acquisitions must all wait for the node before any caller can use the address.
  const count = active.get(key) ?? 0
  let started = sessions.get(key)
  if (count === 0 || started === undefined) {
    started = request<void>(client, "anvil_impersonateAccount", [parameters.address])
    sessions.set(key, started)
  }
  active.set(key, count + 1)
  try {
    await started
  } catch (error) {
    if (sessions.get(key) === started) {
      sessions.delete(key)
      active.delete(key)
    }
    throw error
  }

  let stopped = false
  const stop = async () => {
    if (stopped) return
    stopped = true
    // A reset can clear the node and start a new impersonation before an old handle is disposed.
    if (sessions.get(key) !== started) return
    const remaining = (active.get(key) ?? 0) - 1
    if (remaining > 0) {
      active.set(key, remaining)
      return
    }
    sessions.delete(key)
    if (!active.delete(key)) return
    await request(client, "anvil_stopImpersonatingAccount", [parameters.address])
  }
  return { address: parameters.address, type: "json-rpc", stop, [Symbol.asyncDispose]: stop }
}

/**
 * Turns automatic impersonation of every sender on or off.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function setAutoImpersonate(client: Client, parameters: { readonly enabled: boolean }): Promise<void> {
  return request(client, "anvil_autoImpersonateAccount", [parameters.enabled])
}

/**
 * Makes the node accept a signature as if `address` had made it.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function impersonateSignature(
  client: Client,
  parameters: { readonly signature: Hex; readonly address: Address }
): Promise<void> {
  return request(client, "anvil_impersonateSignature", [[parameters.signature, parameters.address]])
}
