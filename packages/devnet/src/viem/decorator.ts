/**
 * `client.devnet.*`: the anvil methods viem has no action for.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { Account, Chain, Client, Transport } from "viem"

import { addBalance, dealErc20, setErc20Allowance } from "./actions/balances.ts"
import { setChainId, setNextBlockParentBeaconBlockRoot, setNextBlockPrevRandao } from "./actions/blockEnv.ts"
import { impersonate, impersonateSignature, setAutoImpersonate } from "./actions/impersonation.ts"
import { dumpState, reorg, rollback } from "./actions/lifecycle.ts"
import { getIntervalMining, getMiningPaused, mineAt, mineDetailed, setMiningPaused } from "./actions/mining.ts"
import { clearTxpool, dropAllTransactions, getTxpoolContentFrom, removePoolTransactions } from "./actions/pool.ts"
import { getGenesisTime, getLastBlockWallTime, setTime } from "./actions/time.ts"

const actions = {
  addBalance,
  dealErc20,
  setErc20Allowance,
  impersonate,
  setAutoImpersonate,
  impersonateSignature,
  mineDetailed,
  mineAt,
  getIntervalMining,
  setMiningPaused,
  getMiningPaused,
  setTime,
  getGenesisTime,
  getLastBlockWallTime,
  setNextBlockPrevRandao,
  setNextBlockParentBeaconBlockRoot,
  setChainId,
  dropAllTransactions,
  removePoolTransactions,
  getTxpoolContentFrom,
  clearTxpool,
  reorg,
  rollback,
  dumpState
}

type Bound<F> = F extends (client: Client, ...rest: infer Rest) => infer Result ? (...rest: Rest) => Result : never

const bind = (client: Client): DevnetNamespace =>
  Object.fromEntries(
    Object.entries(actions).map(([name, action]) => [
      name,
      (...rest: ReadonlyArray<unknown>) =>
        (action as (client: Client, ...rest: ReadonlyArray<unknown>) => unknown)(client, ...rest)
    ])
  ) as unknown as DevnetNamespace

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
 * The members of `client.devnet`: every standalone action of `devnet/viem`, bound to the client.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type DevnetNamespace = { readonly [Name in keyof typeof actions]: Bound<(typeof actions)[Name]> }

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
    client: Client<transport, chain, account>
  ): DevnetActions => ({ devnet: bind(client as Client) })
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
