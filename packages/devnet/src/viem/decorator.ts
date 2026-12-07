/**
 * `client.devnet.*`: the anvil methods viem has no action for.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { Account, Chain, Client, Transport } from "viem"

/**
 * The actions under `client.devnet`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
// A type alias, not an interface: viem's `extend` needs a return type it can index.
export type DevnetActions = {
  readonly devnet: DevnetNamespace
}

/**
 * The members of `client.devnet`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
// oxlint-disable-next-line typescript/no-empty-interface
export interface DevnetNamespace {}

/**
 * The Tempo actions under `client.devnet.tempo`, on Tempo clients only.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type TempoDevnetActions = {
  readonly devnet: { readonly tempo: TempoNamespace }
}

/**
 * The members of `client.devnet.tempo`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
// oxlint-disable-next-line typescript/no-empty-interface
export interface TempoNamespace {}

/**
 * Returns the decorator that adds `client.devnet` to any client of an anvil node.
 *
 * @stability unstable
 * @category decorators
 * @since 0.0.1
 */
export function devnetActions() {
  return <transport extends Transport, chain extends Chain | undefined, account extends Account | undefined>(
    _client: Client<transport, chain, account>
  ): DevnetActions => ({ devnet: {} })
}

/**
 * Returns the decorator that adds `client.devnet.tempo` to a client of a Tempo node that already has
 * `devnetActions()`.
 *
 * **Details**
 *
 * viem merges decorators shallowly, so this keeps the existing `client.devnet` members and adds `tempo` to them.
 *
 * @stability unstable
 * @category decorators
 * @since 0.0.1
 */
export function tempoDevnetActions() {
  return <transport extends Transport, chain extends Chain | undefined, account extends Account | undefined>(
    client: Client<transport, chain, account> & DevnetActions
  ): TempoDevnetActions & DevnetActions => ({ devnet: { ...client.devnet, tempo: {} } })
}
