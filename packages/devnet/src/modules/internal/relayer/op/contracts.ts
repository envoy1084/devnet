/**
 * Reading an OP Stack chain's L1 contracts from the viem chain a devnet built for it (`l1Contracts`, keyed by the
 * parent's chain id).
 *
 * @since 0.0.1
 */
import type { Address } from "viem"

import * as DevnetError from "../../../../effect/DevnetError.ts"
import type * as Route from "../../../../effect/Route.ts"

/**
 * The address of one of an L2's contracts on its L1; throws an `InvalidConfig` `DevnetError` when the chain was declared
 * without them.
 *
 * @internal
 */
export const l1Contract = (
  l2: Route.Endpoint,
  l1: Route.Endpoint,
  name: "portal" | "l1StandardBridge" | "disputeGameFactory"
): Address => {
  const entries = l2.handle.chain.contracts?.[name] as
    | Readonly<Record<number, { readonly address: Address }>>
    | undefined
  const address = entries?.[l1.chainId]?.address
  if (address === undefined) {
    throw new DevnetError.DevnetError({
      module: "Relayer",
      method: "flush",
      chain: l2.name,
      reason: new DevnetError.InvalidConfig({
        path: "l1Contracts",
        description: `has no ${name} on "${l1.name}": declare the chain with l1Contracts (superchain() gives them)`
      })
    })
  }
  return address
}
