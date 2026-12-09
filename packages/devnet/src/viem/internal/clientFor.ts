import type { Account, Address, Chain, PublicActions, TestClient, Transport, WalletActions } from "viem"
import type { PublicActionsL1, PublicActionsL2, WalletActionsL1, WalletActionsL2 } from "viem/op-stack"
import type { TempoActions } from "viem/tempo"

/** @internal */
export type ClientFamily = "ethereum" | "opStack" | "base" | "tempo" | "monad" | "celo" | "custom"

/** @internal */
export interface DevnetTransportHandle {
  readonly chain: string
  readonly rpcUrl: string
}

/** @internal */
export type DevnetTransport = Transport<"devnet", { readonly devnet: DevnetTransportHandle }>

/** @internal */
export interface DevnetActions {
  readonly dealErc20: (params: {
    readonly token: Address
    readonly to: Address
    readonly amount: bigint
  }) => Promise<void>
  readonly mineAndDrain: (params?: { readonly maxRounds?: number | undefined }) => Promise<void>
}

/**
 * The client type of a chain: a viem test client in anvil mode with public, wallet and devnet actions,
 * plus the family's viem actions. `IsParent` adds the OP Stack L1 actions to a chain that parents an
 * OP-family chain.
 *
 * @internal
 */
export type ClientFor<
  F extends ClientFamily,
  IsParent extends boolean,
  chain extends Chain,
  account extends Account | undefined = undefined
> =
  & TestClient<"anvil", DevnetTransport, chain, account, true>
  & PublicActions<DevnetTransport, chain, account>
  & WalletActions<chain, account>
  & { readonly devnet: DevnetActions }
  & (F extends "opStack" | "base" ? PublicActionsL2<chain, account> & WalletActionsL2<chain, account> : unknown)
  & (IsParent extends true ? PublicActionsL1<chain, account> & WalletActionsL1<chain, account> : unknown)
  & (F extends "tempo" ? TempoActions<chain, account> : unknown)
