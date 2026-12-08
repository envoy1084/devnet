/**
 * OP Stack deposits on an L2 anvil: the unsigned `0x7E` deposit transaction op-node would derive from an L1
 * `TransactionDeposited` log, sent as is (`anvil -n optimism` and `-n base` accept it), so the L2 hash is the one viem's
 * `getL2TransactionHashes` predicts. On OP Stack and Base chains only, under `client.devnet`.
 *
 * @stability unstable
 * @since 0.0.1
 */
import {
  type Address,
  type Client,
  formatTransactionReceipt,
  type Hex,
  keccak256,
  type RpcTransactionReceipt,
  type TransactionReceipt
} from "viem"
import { getSourceHash, opaqueDataToDepositData, serializeTransaction } from "viem/op-stack"

import { request } from "../internal/request.ts"

/**
 * A deposit's fields: the source hash identifies it (op-node derives it from the L1 block hash and log index).
 *
 * @stability unstable
 * @category op-stack
 * @since 0.0.1
 */
export interface DepositFields {
  readonly sourceHash: Hex
  /** The depositor, aliased by the portal when it is a contract. */
  readonly from: Address
  /** `null` creates a contract. */
  readonly to: Address | null
  /** ETH minted to `from` on the L2 before the call. */
  readonly mint: bigint
  readonly value: bigint
  readonly gas: bigint
  readonly data: Hex
  readonly isSystemTx?: boolean | undefined
}

/**
 * An L1 `TransactionDeposited` log, as viem's `extractTransactionDepositedLogs` decodes it.
 *
 * @stability unstable
 * @category op-stack
 * @since 0.0.1
 */
export interface DepositLog {
  readonly blockHash: Hex
  readonly logIndex: number
  readonly args: { readonly from: Address; readonly to: Address; readonly opaqueData: Hex }
}

/**
 * The deposit an L1 `TransactionDeposited` log asks for, with the user-deposit source hash op-node computes.
 *
 * @stability unstable
 * @category op-stack
 * @since 0.0.1
 */
export const depositFromLog = (log: DepositLog): DepositFields => {
  const data = opaqueDataToDepositData(log.args.opaqueData)
  return {
    sourceHash: getSourceHash({ domain: "userDeposit", l1BlockHash: log.blockHash, l1LogIndex: log.logIndex }),
    from: log.args.from,
    to: data.isCreation ? null : log.args.to,
    mint: data.mint,
    value: data.value,
    gas: data.gas,
    data: data.data,
    isSystemTx: false
  }
}

/**
 * The serialized `0x7E` deposit transaction and its hash.
 *
 * @stability unstable
 * @category op-stack
 * @since 0.0.1
 */
export const serializeDeposit = (deposit: DepositFields): { readonly serialized: Hex; readonly hash: Hex } => {
  const serialized = serializeTransaction({
    type: "deposit",
    sourceHash: deposit.sourceHash,
    from: deposit.from,
    to: deposit.to ?? undefined,
    mint: deposit.mint,
    value: deposit.value,
    gas: deposit.gas,
    isSystemTx: deposit.isSystemTx ?? false,
    data: deposit.data
  })
  return { serialized, hash: keccak256(serialized) }
}

/**
 * Includes a deposit on this L2 now and returns its receipt (`type: "deposit"`). A deposit whose call reverts is
 * still included, with `status: "reverted"`, and still mints.
 *
 * **Example** (Relaying an L1 deposit by hand)
 *
 * ```ts
 * import { extractTransactionDepositedLogs } from "viem/op-stack"
 *
 * declare const l1Receipt: import("viem").TransactionReceipt
 * declare const op: import("devnet/viem").DevnetClient & import("devnet/viem").OpDevnetActions
 *
 * const [log] = extractTransactionDepositedLogs(l1Receipt)
 * const receipt = await op.devnet.injectDeposit({ log: log! })
 * ```
 *
 * @stability unstable
 * @category op-stack
 * @since 0.0.1
 */
export async function injectDeposit(
  client: Client,
  parameters: { readonly log: DepositLog } | DepositFields
): Promise<TransactionReceipt> {
  const deposit = "log" in parameters ? depositFromLog(parameters.log) : parameters
  const { serialized } = serializeDeposit(deposit)
  const receipt = await request<RpcTransactionReceipt>(client, "eth_sendRawTransactionSync", [serialized])
  // viem's core formatter does not know the deposit type (anvil reports it as `0x7E`).
  return { ...formatTransactionReceipt(receipt), type: "deposit" }
}
