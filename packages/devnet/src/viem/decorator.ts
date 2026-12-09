/**
 * `client.devnet.*`: the anvil methods viem has no action for.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { Abi, Account, Chain, Client, Transport } from "viem"

import { addBalance, dealErc20, setErc20Allowance } from "./actions/balances.ts"
import { setChainId, setNextBlockParentBeaconBlockRoot, setNextBlockPrevRandao } from "./actions/blockEnv.ts"
import {
  deployArtifact,
  type DeployArtifactParameters,
  type DeployArtifactReturnType,
  deterministicDeploy,
  etchArtifact,
  label
} from "./actions/deploy.ts"
import { findErc20BalanceSlot } from "./actions/findErc20BalanceSlot.ts"
import { fundErc20 } from "./actions/fundErc20.ts"
import { impersonate, impersonateSignature, setAutoImpersonate } from "./actions/impersonation.ts"
import { getBlobByHash, getBlobsByTransactionHash, metadata, nodeInfo } from "./actions/introspection.ts"
import { dumpState, reorg, rollback } from "./actions/lifecycle.ts"
import { getIntervalMining, getMiningPaused, mineAt, mineDetailed, setMiningPaused } from "./actions/mining.ts"
import { injectDeposit } from "./actions/opStack.ts"
import { clearTxpool, dropAllTransactions, getTxpoolContentFrom, removePoolTransactions } from "./actions/pool.ts"
import { send } from "./actions/send.ts"
import { resend, sendRawTransactionConditional, sendTransactionSync } from "./actions/sends.ts"
import { simulateAt, type SimulateAtOptions, type SimulateAtResult } from "./actions/simulateAt.ts"
import { callBundle, callMany } from "./actions/simulation.ts"
import * as Tempo from "./actions/tempo.ts"
import { getGenesisTime, getLastBlockWallTime, setTime } from "./actions/time.ts"
import { traceCall, traceTransaction } from "./actions/tracing.ts"
import { decodeLogs } from "./decode.ts"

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
  dumpState,
  nodeInfo,
  metadata,
  getBlobByHash,
  getBlobsByTransactionHash,
  sendTransactionSync,
  sendRawTransactionConditional,
  resend,
  callMany,
  callBundle,
  traceTransaction,
  traceCall,
  send,
  simulateAt,
  fundErc20,
  findErc20BalanceSlot,
  deployArtifact,
  deterministicDeploy,
  etchArtifact,
  label,
  decodeLogs
}

const tempoActions = {
  dealTip20: Tempo.dealTip20,
  fundFeeToken: Tempo.fundFeeToken,
  setFeeTokenBalance: Tempo.setFeeTokenBalance,
  setFeePayer: Tempo.setFeePayer,
  getFeePayer: Tempo.getFeePayer,
  setFeeToken: Tempo.setFeeToken,
  setValidatorFeeToken: Tempo.setValidatorFeeToken,
  setFeeAmmLiquidity: Tempo.setFeeAmmLiquidity,
  createToken: Tempo.createToken,
  consensusIdentity: Tempo.consensusIdentity,
  rotateConsensusIdentity: Tempo.rotateConsensusIdentity,
  getFinalization: Tempo.getFinalization,
  getLatest: Tempo.getLatest,
  signRawTransaction: Tempo.signRawTransaction,
  classifyTransaction: Tempo.classifyTransaction
}

type Bound<F> = F extends (client: Client, ...rest: infer Rest) => infer Result ? (...rest: Rest) => Result : never

const bind = <Actions extends Record<string, (client: Client, ...rest: Array<never>) => unknown>>(
  client: Client,
  group: Actions
): { readonly [Name in keyof Actions]: Bound<Actions[Name]> } =>
  Object.fromEntries(
    Object.entries(group).map(([name, action]) => [
      name,
      (...rest: Array<unknown>) => (action as (client: Client, ...rest: Array<unknown>) => unknown)(client, ...rest)
    ])
  ) as never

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
export type DevnetNamespace =
  & { readonly [Name in Exclude<keyof typeof actions, GenericAction>]: Bound<(typeof actions)[Name]> }
  & {
    readonly deployArtifact: <const abi extends Abi>(
      parameters: DeployArtifactParameters<abi>
    ) => Promise<DeployArtifactReturnType<abi, Client>>
    readonly deterministicDeploy: <const abi extends Abi>(
      parameters: Parameters<typeof deterministicDeploy<abi>>[1]
    ) => ReturnType<typeof deterministicDeploy<abi>>
    readonly simulateAt: <const calls extends ReadonlyArray<unknown>>(
      options: SimulateAtOptions<calls>
    ) => Promise<SimulateAtResult<calls>>
  }

// Generic actions, written out: inferring through `Bound` would replace their type parameters with constraints.
type GenericAction = "deployArtifact" | "deterministicDeploy" | "simulateAt"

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
export type TempoNamespace = { readonly [Name in keyof typeof tempoActions]: Bound<(typeof tempoActions)[Name]> }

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
    // The generic actions are the same functions; `bind`'s mapped type cannot carry their type parameters.
  ): DevnetActions => ({ devnet: bind(client as Client, actions) as unknown as DevnetNamespace })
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
  ): TempoDevnetActions & DevnetActions => ({
    devnet: { ...client.devnet, tempo: bind(client as Client, tempoActions) }
  })
}

/**
 * The OP Stack actions under `client.devnet` (OP Stack and Base chains).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type OpDevnetActions = {
  readonly devnet: { readonly injectDeposit: Bound<typeof injectDeposit> }
}

/**
 * Returns the decorator that adds `client.devnet.injectDeposit` to a client of an OP Stack or Base node that already
 * has `devnetActions()`.
 *
 * @stability unstable
 * @category decorators
 * @since 0.0.1
 */
export function opDevnetActions() {
  return <transport extends Transport, chain extends Chain | undefined, account extends Account | undefined>(
    client: Client<transport, chain, account> & DevnetActions
  ): OpDevnetActions & DevnetActions => ({
    devnet: { ...client.devnet, injectDeposit: (parameters) => injectDeposit(client as Client, parameters) }
  })
}
