/**
 * Finding where an ERC-20 token stores a holder's balance, without changing anything.
 *
 * @stability unstable
 * @since 0.0.1
 */
import {
  type Address,
  type BlockTag,
  type Client,
  decodeFunctionResult,
  encodeAbiParameters,
  encodeFunctionData,
  erc20Abi,
  type Hex,
  keccak256,
  numberToHex,
  pad
} from "viem"
import { call, createAccessList } from "viem/actions"

/**
 * How a token lays out balances: a mapping at `slot` (Solidity hashes `holder ‖ slot`, Vyper `slot ‖ holder`), or
 * a slot found for one holder only, such as Solady's seeded layout.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Erc20BalanceSlot =
  | { readonly kind: "mapping"; readonly slot: bigint; readonly order: "key-slot" | "slot-key" }
  | { readonly kind: "raw"; readonly slot: Hex }

/**
 * Where a holder's balance is: the storage `slot` of the contract at `address` (the token, or a proxy's storage),
 * its layout, and `bits` when the balance shares its word with other data (the low `bits` bits hold it).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Erc20BalanceLocation {
  readonly address: Address
  readonly slot: Hex
  readonly layout: Erc20BalanceSlot
  readonly bits: number | undefined
}

// Include high bits in every supported width so their masked values are distinguishable.
const marker = BigInt(`0x${"d3e7c0de".repeat(8)}`)
const widths = [255, 128, 112, 96, 64]

const mappingLayout = (slot: Hex, holder: Address): Erc20BalanceSlot => {
  for (let index = BigInt(0); index < BigInt(64); index++) {
    if (keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [holder, index])) === slot) {
      return { kind: "mapping", slot: index, order: "key-slot" }
    }
    if (keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "address" }], [index, holder])) === slot) {
      return { kind: "mapping", slot: index, order: "slot-key" }
    }
  }
  return { kind: "raw", slot }
}

/**
 * The storage slot of `holder` for a layout.
 *
 * @stability unstable
 * @category utils
 * @since 0.0.1
 */
export function balanceSlotOf(layout: Erc20BalanceSlot, holder: Address): Hex {
  if (layout.kind === "raw") return layout.slot
  return layout.order === "key-slot"
    ? keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [holder, layout.slot]))
    : keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "address" }], [layout.slot, holder]))
}

/** @internal */
export async function probeBalanceSlot(
  client: Client,
  token: Address,
  data: Hex,
  address: Address,
  slot: Hex,
  blockTag?: BlockTag
): Promise<{ readonly bits: number | undefined } | undefined> {
  const result = await call(client, {
    to: token,
    data,
    blockTag,
    stateOverride: [{ address, stateDiff: [{ slot, value: word(marker) }] }]
  }).catch(() => undefined)
  if (result?.data === undefined || result.data === "0x") return undefined
  const balance = decodeFunctionResult({ abi: erc20Abi, functionName: "balanceOf", data: result.data })
  if (balance === marker) return { bits: undefined }
  const bits = widths.find((width) => balance === (marker & ((BigInt(1) << BigInt(width)) - BigInt(1))))
  return bits === undefined ? undefined : { bits }
}

/**
 * Finds the storage slot holding `holder`'s balance of `token`.
 *
 * **Details**
 *
 * The slots `balanceOf(holder)` reads (from `eth_createAccessList`) are the candidates; each is tried with an
 * `eth_call` that overrides it with a marker value, so nothing is written. The slot whose override `balanceOf`
 * returns (or returns in its low bits, for packed balances) is the balance. Proxies work: the slot is in the proxy's
 * storage. Returns `undefined` when no storage word holds the balance, as for rebasing tokens.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export async function findErc20BalanceSlot(client: Client, parameters: {
  readonly token: Address
  readonly holder: Address
  readonly blockTag?: BlockTag | undefined
}): Promise<Erc20BalanceLocation | undefined> {
  const data = encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [parameters.holder] })
  const { accessList } = await createAccessList(client, { to: parameters.token, data, blockTag: parameters.blockTag })
  for (const entry of accessList) {
    for (const slot of entry.storageKeys) {
      const match = await probeBalanceSlot(client, parameters.token, data, entry.address, slot, parameters.blockTag)
      if (match !== undefined) {
        return { address: entry.address, slot, layout: mappingLayout(slot, parameters.holder), bits: match.bits }
      }
    }
  }
  return undefined
}

/** @internal */
export const word = (value: bigint): Hex => pad(numberToHex(value), { size: 32 })
