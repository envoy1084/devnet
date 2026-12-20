/**
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import { type Abi, type Address, type Client, erc20Abi, getContract, type JsonRpcAccount, numberToHex } from "viem"
import { getBalance, readContract } from "viem/actions"

import { setErc20Allowance } from "../../viem/actions/balances.ts"
import {
  deployArtifact,
  type DeployArtifactParameters,
  type DeployArtifactReturnType
} from "../../viem/actions/deploy.ts"
import { fundErc20 } from "../../viem/actions/fundErc20.ts"
import { impersonate as viemImpersonate } from "../../viem/actions/impersonation.ts"
import { send as viemSend, type SendParameters, type SendReturnType } from "../../viem/actions/send.ts"
import { FundingFailedError } from "../../viem/errors.ts"
import { request } from "../../viem/internal/request.ts"
import type * as DevnetError from "../DevnetError.ts"
import { use } from "./chainUse.ts"

/**
 * Mines `blocks` blocks (1 by default), `interval` seconds apart (the chain's `timestampInterval` by default).
 *
 * **Details**
 *
 * anvil stamps blocks by the timestamp interval devnet sets on every chain and ignores `anvil_mine`'s own interval,
 * so a given `interval` replaces the chain's for these blocks, and `timestampInterval` is set back afterwards, even on
 * failure or interruption.
 *
 * @internal
 */
export const mine = (
  client: Client,
  options: { readonly blocks?: number | undefined; readonly interval?: number | undefined } = {},
  timestampInterval: number | "wall-clock"
): Effect.Effect<void, DevnetError.DevnetError> => {
  const blocks = use(
    client,
    (scoped) => request<void>(scoped, "anvil_mine", [numberToHex(options.blocks ?? 1)]),
    "mine"
  )
  const interval = options.interval
  if (interval === undefined) return blocks
  return Effect.acquireUseRelease(
    use(client, (scoped) => request<void>(scoped, "anvil_setBlockTimestampInterval", [interval]), "mine"),
    () => blocks,
    () =>
      use(
        client,
        (scoped) =>
          timestampInterval === "wall-clock"
            ? request<boolean>(scoped, "anvil_removeBlockTimestampInterval").then(() => undefined)
            : request<void>(scoped, "anvil_setBlockTimestampInterval", [timestampInterval]),
        "mine"
      )
  )
}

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
 * Sets an address's balance of an ERC-20 token, with `fundErc20`'s strategies.
 *
 * @internal
 */
export const dealErc20 = (
  client: Client,
  options: { readonly token: Address; readonly to: Address; readonly amount: bigint }
): Effect.Effect<void, DevnetError.DevnetError> =>
  use(client, (scoped) => fundErc20(scoped, options).then(() => undefined), "dealErc20")

/**
 * Funds an address without a transaction: ether with `anvil_setBalance`, tokens with `fundErc20`. With `mine`,
 * mines a block afterwards, for services that read state by block number.
 *
 * @internal
 */
export const fund = (
  client: Client,
  parameters: {
    readonly address: Address
    readonly ether?: bigint | undefined
    readonly tokens?: Readonly<Record<Address, bigint>> | undefined
    readonly mine?: boolean | undefined
  }
): Effect.Effect<void, DevnetError.DevnetError> =>
  use(client, async (scoped) => {
    if (parameters.ether !== undefined) {
      await request(scoped, "anvil_setBalance", [parameters.address, numberToHex(parameters.ether)])
    }
    for (const [token, amount] of Object.entries(parameters.tokens ?? {})) {
      await fundErc20(scoped, { token: token as Address, to: parameters.address, amount })
    }
    if (parameters.mine === true) await request(scoped, "anvil_mine", ["0x1", "0x0"])
  }, "fund")

/**
 * Sets the ERC-20 allowance `owner` gives `spender`, and checks it.
 *
 * @internal
 */
export const setAllowance = (
  client: Client,
  parameters: { readonly token: Address; readonly owner: Address; readonly spender: Address; readonly amount: bigint }
): Effect.Effect<void, DevnetError.DevnetError> =>
  use(client, async (scoped) => {
    await setErc20Allowance(scoped, parameters)
    const allowance = await readContract(scoped, {
      address: parameters.token,
      abi: erc20Abi,
      functionName: "allowance",
      args: [parameters.owner, parameters.spender]
    })
    if (allowance !== parameters.amount) {
      throw new FundingFailedError({
        token: parameters.token,
        holder: parameters.owner,
        tried: ["anvil_setERC20Allowance"]
      })
    }
  }, "setAllowance")

/**
 * Impersonates an address until the scope closes, sharing the reference count of the Promise-side `impersonate`.
 * Stopping never fails the scope's release: a failure to stop is logged.
 *
 * @internal
 */
export const impersonate = (
  client: Client,
  parameters: { readonly address: Address; readonly lendEther?: bigint | undefined }
): Effect.Effect<JsonRpcAccount, DevnetError.DevnetError, Scope.Scope> =>
  Effect.acquireRelease(
    use(client, async (scoped) => {
      const account = await viemImpersonate(scoped, { address: parameters.address })
      if (parameters.lendEther === undefined) return { account, balance: undefined }
      const balance = await getBalance(scoped, { address: parameters.address })
      await request(scoped, "anvil_setBalance", [parameters.address, numberToHex(balance + parameters.lendEther)])
      return { account, balance }
    }, "impersonate"),
    ({ account, balance }) =>
      use(client, async (scoped) => {
        // The exact balance from before the loan, whatever was spent meanwhile.
        if (balance !== undefined) await request(scoped, "anvil_setBalance", [parameters.address, numberToHex(balance)])
        await account.stop()
      }, "stopImpersonating").pipe(Effect.catchCause(Effect.logWarning))
  ).pipe(Effect.map(({ account }): JsonRpcAccount => ({ address: account.address, type: account.type })))

/**
 * Sends a transaction and returns its receipt; a revert fails with `ContractReverted` naming the deepest failing call.
 *
 * @internal
 */
export const send = (client: Client, request: SendParameters): Effect.Effect<SendReturnType, DevnetError.DevnetError> =>
  use(client, (scoped) => viemSend(scoped, request), "send")

/**
 * Deploys an artifact and registers its label.
 *
 * @internal
 */
export const deploy = <const abi extends Abi>(
  client: Client,
  parameters: DeployArtifactParameters<abi>
): Effect.Effect<DeployArtifactReturnType<abi, Client>, DevnetError.DevnetError> =>
  use(client, (scoped) => deployArtifact(scoped as Client, parameters), "deploy").pipe(
    // The instance reads and writes through the chain's own client, not the call's scoped one.
    Effect.map((deployed) => ({
      ...deployed,
      contract: getContract({ address: deployed.address, abi: parameters.artifact.abi, client })
    }))
  )
