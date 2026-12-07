/**
 * @since 0.0.1
 */
import type { Client } from "viem"

/**
 * Sends an anvil method viem has no action for. The parameters are as anvil 1.10.1 takes them, checked by the tests.
 *
 * @internal
 */
export const request = <T>(client: Client, method: string, params: ReadonlyArray<unknown> = []): Promise<T> =>
  client.request({ method, params } as never) as Promise<T>
