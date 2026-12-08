/**
 * Reading an OP Stack chain's L1 contracts from the viem chain a devnet built for it (`l1Contracts`, keyed by the
 * parent's chain id).
 *
 * @since 0.0.1
 */
import type { Address } from "viem"

import type * as Route from "../../../../effect/Route.ts"

/**
 * The address of one of an L2's contracts on its L1; throws a readable error when the chain has none.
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
    throw new Error(
      `chain "${l2.name}" has no ${name} on "${l1.name}": declare it with l1Contracts (superchain() gives them)`
    )
  }
  return address
}
