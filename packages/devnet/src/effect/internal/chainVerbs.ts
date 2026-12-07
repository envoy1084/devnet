/**
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import { type Address, type Client, type JsonRpcAccount, numberToHex } from "viem"

import { dealErc20 as viemDealErc20 } from "../../viem/actions/balances.ts"
import { impersonate as viemImpersonate } from "../../viem/actions/impersonation.ts"
import { send as viemSend, type SendParameters, type SendReturnType } from "../../viem/actions/send.ts"
import { request } from "../../viem/internal/request.ts"
import type * as DevnetError from "../DevnetError.ts"
import { use } from "./chainUse.ts"

/**
 * Mines `blocks` blocks (1 by default), `interval` seconds apart (0 by default; anvil's own default is 1).
 *
 * @internal
 */
export const mine = (
  client: Client,
  options: { readonly blocks?: number | undefined; readonly interval?: number | undefined } = {}
): Effect.Effect<void, DevnetError.DevnetError> =>
  use(
    client,
    (scoped) =>
      request<void>(scoped, "anvil_mine", [numberToHex(options.blocks ?? 1), numberToHex(options.interval ?? 0)]),
    "mine"
  )

/**
 * Sets an address's ether balance, in wei.
 *
 * @internal
 */
export const setBalance = (
  client: Client,
  parameters: { readonly address: Address; readonly value: bigint }
): Effect.Effect<void, DevnetError.DevnetError> =>
  use(
    client,
    (scoped) => request<void>(scoped, "anvil_setBalance", [parameters.address, numberToHex(parameters.value)]),
    "setBalance"
  )

/**
 * Sets an address's balance of an ERC-20 token.
 *
 * @internal
 */
export const dealErc20 = (
  client: Client,
  options: { readonly token: Address; readonly to: Address; readonly amount: bigint }
): Effect.Effect<void, DevnetError.DevnetError> => use(client, (scoped) => viemDealErc20(scoped, options), "dealErc20")

/**
 * Impersonates an address until the scope closes, sharing the reference count of the Promise-side `impersonate`.
 * Stopping never fails the scope's release: a failure to stop is logged.
 *
 * @internal
 */
export const impersonate = (
  client: Client,
  parameters: { readonly address: Address }
): Effect.Effect<JsonRpcAccount, DevnetError.DevnetError, Scope.Scope> =>
  Effect.acquireRelease(
    use(client, (scoped) => viemImpersonate(scoped, parameters), "impersonate"),
    (account) => use(client, () => account.stop(), "stopImpersonating").pipe(Effect.catchCause(Effect.logWarning))
  ).pipe(Effect.map(({ address, type }): JsonRpcAccount => ({ address, type })))

/**
 * Sends a transaction and returns its receipt; a revert fails with `ContractReverted` naming the deepest failing call.
 *
 * @internal
 */
export const send = (client: Client, request: SendParameters): Effect.Effect<SendReturnType, DevnetError.DevnetError> =>
  use(client, (scoped) => viemSend(scoped, request), "send")
