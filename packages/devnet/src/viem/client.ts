/**
 * The viem client of a devnet chain.
 *
 * `createDevnetClient` returns a real viem `TestClient` in anvil mode with public and wallet actions, the family's
 * viem actions (OP Stack L2 actions, L1 actions for a chain that OP chains settle on, Tempo actions) and
 * `client.devnet`. Everything about it is plain viem, so it works wherever viem expects a client.
 *
 * @stability unstable
 * @since 0.0.1
 */
import {
  type Account,
  type Chain,
  type Client,
  createTestClient,
  type PublicActions,
  publicActions,
  rpcSchema,
  type TestActions,
  type TestRpcSchema,
  type WalletActions,
  walletActions
} from "viem"
import {
  type PublicActionsL1,
  publicActionsL1,
  type PublicActionsL2,
  publicActionsL2,
  type WalletActionsL1,
  walletActionsL1,
  type WalletActionsL2,
  walletActionsL2
} from "viem/op-stack"
import { type TempoActions, tempoActions } from "viem/tempo"

import {
  type DevnetActions,
  devnetActions,
  type OpDevnetActions,
  opDevnetActions,
  type TempoDevnetActions,
  tempoDevnetActions
} from "./decorator.ts"
import type { DevnetRpcSchema } from "./schema.ts"
import type { DevnetTransport, Family } from "./transport.ts"

/**
 * The client settings of every devnet client: no caching, so a block number is never stale after a revert, and
 * 50 ms polling instead of viem's 4 s on local chains.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const clientDefaults: { readonly cacheTime: 0; readonly pollingInterval: 50 } = {
  cacheTime: 0,
  pollingInterval: 50
}

/**
 * The actions of a devnet client of family `F`: anvil's test actions, public and wallet actions, `client.devnet`,
 * and the family's viem actions.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ActionsFor<
  F extends Family,
  L1 extends boolean,
  chain extends Chain,
  account extends Account | undefined = undefined
> =
  & { readonly mode: "anvil" }
  & TestActions
  & PublicActions<DevnetTransport, chain, account>
  & WalletActions<chain, account>
  & DevnetActions
  & (F extends "opStack" | "base" ? PublicActionsL2<chain, account> & WalletActionsL2<chain, account> & OpDevnetActions
    : unknown)
  & (L1 extends true ? PublicActionsL1<chain, account> & WalletActionsL1<chain, account> : unknown)
  & (F extends "tempo" ? TempoActions<chain, account> & TempoDevnetActions : unknown)

/**
 * The client type of a chain of family `F`; `L1` adds the OP Stack L1 actions to a chain that OP chains settle on.
 *
 * **Details**
 *
 * It is the client viem itself infers for `createTestClient(…).extend(…)`, with the actions as its extension, so
 * `client.extend(…)` keeps every action.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ClientFor<
  F extends Family,
  L1 extends boolean,
  chain extends Chain,
  account extends Account | undefined = undefined
> = Client<
  DevnetTransport,
  chain,
  account,
  [...TestRpcSchema<"anvil">, ...DevnetRpcSchema],
  ActionsFor<F, L1, chain, account>
>

/**
 * The client of any devnet chain.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type DevnetClient = ClientFor<Family, boolean, Chain, Account | undefined>

const isOpFamily = (family: Family) => family === "opStack" || family === "base"

/**
 * Creates the client of a devnet chain.
 *
 * **Details**
 *
 * `family` adds the family's viem actions: OP Stack L2 actions for `opStack` and `base`, Tempo actions for `tempo`.
 * `l1: true` adds the OP Stack L1 actions (deposits, withdrawals) to a chain that OP chains settle on.
 *
 * **Example** (A client for an OP Stack chain)
 *
 * ```ts
 * import { optimism } from "viem/chains"
 * import { createDevnetClient, devnetTransport, localChain, makeTransportHandle } from "devnet/viem"
 *
 * const rpcUrl = "http://127.0.0.1:8545"
 * const handle = makeTransportHandle({ rpcUrl, chain: "op", chainId: 901, family: "opStack" })
 * const client = createDevnetClient({
 *   chain: localChain(optimism, { id: 901, rpcUrl }),
 *   transport: devnetTransport(handle),
 *   family: "opStack"
 * })
 *
 * await client.estimateL1Gas({ account: "0x…", to: "0x…" })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export function createDevnetClient<
  const chain extends Chain,
  const F extends Family = "ethereum",
  const L1 extends boolean = false,
  account extends Account | undefined = undefined
>(parameters: {
  readonly chain: chain
  readonly transport: DevnetTransport
  readonly family?: F | undefined
  readonly l1?: L1 | undefined
  readonly account?: account | undefined
}): ClientFor<F, L1, chain, account> {
  const family: Family = parameters.family ?? "ethereum"
  let client: any = createTestClient({
    mode: "anvil",
    chain: parameters.chain,
    transport: parameters.transport,
    account: parameters.account,
    rpcSchema: rpcSchema<DevnetRpcSchema>(),
    // A `ccipRead` object of the client's own, which every scoped and extended copy shares: a module that replays
    // CCIP-Read answers (capture's `ccipRead`) installs its `request` there. Empty, it changes nothing: viem asks the
    // gateways. `createTestClient`'s type has no `ccipRead`, but it hands every option to `createClient`, which keeps it.
    ...({ ccipRead: {} } as {}),
    ...clientDefaults
  })
    .extend(publicActions)
    .extend(walletActions)
    .extend(devnetActions())
  if (isOpFamily(family)) {
    client = client.extend(publicActionsL2()).extend(walletActionsL2()).extend(opDevnetActions())
  }
  if (parameters.l1 === true) client = client.extend(publicActionsL1()).extend(walletActionsL1())
  if (family === "tempo") client = client.extend(tempoActions()).extend(tempoDevnetActions())
  // The one cast of the layer: the decorators chosen at run time match the type table, which a type test checks
  // against the inferred composition for every family.
  return client as ClientFor<F, L1, chain, account>
}
