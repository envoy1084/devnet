/**
 * One-at-a-time helper calls per contract: helpers that read, change and write storage must not interleave.
 *
 * @since 0.0.1
 */
import type { Address, Client } from "viem"

const queues = new WeakMap<object, Map<string, Promise<unknown>>>()

/**
 * Runs `f` after the calls already queued for `contract` on `client`'s chain, whether they succeeded or not.
 *
 * @since 0.0.1
 */
export const serial = <A>(client: Client, contract: Address, f: () => Promise<A>): Promise<A> => {
  let queue = queues.get(client)
  if (queue === undefined) {
    queue = new Map()
    queues.set(client, queue)
  }
  const key = contract.toLowerCase()
  const result = (queue.get(key) ?? Promise.resolve()).then(f, f)
  queue.set(key, result.catch(() => undefined))
  return result
}
