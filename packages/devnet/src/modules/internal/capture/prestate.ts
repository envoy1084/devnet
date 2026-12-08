/**
 * The state a set of calls reads, from geth's `prestateTracer`, merged across calls.
 *
 * @since 0.0.1
 */
import type { Address, Hex } from "viem"

/**
 * One account as the tracer reports it: what the calls read of it.
 *
 * @since 0.0.1
 */
export interface Account {
  code: Hex | undefined
  nonce: number | undefined
  balance: Hex | undefined
  readonly storage: Map<Hex, Hex>
}

/**
 * Accounts by lowercase address.
 *
 * @since 0.0.1
 */
export type Prestate = Map<string, Account>

/**
 * What `prestateTracer` returns for one call.
 *
 * @since 0.0.1
 */
export type TracerResult = Readonly<
  Record<string, {
    readonly code?: Hex | undefined
    readonly nonce?: number | undefined
    readonly balance?: Hex | undefined
    readonly storage?: Readonly<Record<Hex, Hex>> | undefined
  }>
>

/**
 * Adds one call's prestate to `into`: the union of accounts and slots, the first value seen kept (every call ran
 * against the same block).
 *
 * @since 0.0.1
 */
export const merge = (into: Prestate, result: TracerResult): Prestate => {
  for (const [address, state] of Object.entries(result)) {
    const key = address.toLowerCase()
    const account = into.get(key) ?? { code: undefined, nonce: undefined, balance: undefined, storage: new Map() }
    account.code ??= state.code
    account.nonce ??= state.nonce
    account.balance ??= state.balance
    for (const [slot, value] of Object.entries(state.storage ?? {})) {
      if (!account.storage.has(slot as Hex)) account.storage.set(slot as Hex, value)
    }
    into.set(key, account)
  }
  return into
}

/**
 * Leaves out whole accounts, or some of their slots.
 *
 * @since 0.0.1
 */
export const exclude = (
  prestate: Prestate,
  rules: ReadonlyArray<{ readonly address: Address; readonly slots?: ReadonlyArray<Hex> | "all" | undefined }>
): Prestate => {
  for (const rule of rules) {
    const key = rule.address.toLowerCase()
    if (rule.slots === undefined || rule.slots === "all") {
      prestate.delete(key)
      continue
    }
    const account = prestate.get(key)
    for (const slot of rule.slots) {
      for (const stored of account?.storage.keys() ?? []) {
        if (BigInt(stored) === BigInt(slot)) account!.storage.delete(stored)
      }
    }
  }
  return prestate
}
