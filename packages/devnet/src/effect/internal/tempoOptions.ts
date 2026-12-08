/**
 * Tempo's fee payer as anvil needs it: an address of one of its own dev accounts, since anvil co-signs sponsored
 * transactions with that account's key.
 *
 * @since 0.0.1
 */
import * as Redacted from "effect/Redacted"
import type { Address } from "viem"
import { mnemonicToAccount } from "viem/accounts"

import type { AccountsOptions } from "../AnvilOptions.ts"

const defaultPhrase = "test test test test test test test test test test test junk"
const defaultPath = "m/44'/60'/0'/0/"

/**
 * The address of dev account `index`, when the mnemonic is known (anvil's default or a phrase); `undefined` for a
 * random or seeded one.
 *
 * @internal
 */
export const devAddress = (accounts: AccountsOptions | undefined, index: number): Address | undefined => {
  const mnemonic = accounts?.mnemonic
  if (mnemonic !== undefined && !("phrase" in mnemonic)) return undefined
  const phrase = mnemonic === undefined
    ? defaultPhrase
    : Redacted.isRedacted(mnemonic.phrase)
    ? Redacted.value(mnemonic.phrase)
    : mnemonic.phrase
  return mnemonicToAccount(phrase, { path: `${accounts?.derivationPath ?? defaultPath}${index}` as never }).address
}

/**
 * The fee payer's address: an address as given, or a dev account's by index.
 *
 * @internal
 */
export const feePayerAddress = (
  feePayer: Address | { readonly account: number } | undefined,
  accounts: AccountsOptions | undefined
): Address | undefined => typeof feePayer === "object" ? devAddress(accounts, feePayer.account) : feePayer

/**
 * Why a fee payer cannot work: not a dev account anvil holds the key of. `undefined` when it can.
 *
 * @internal
 */
export const feePayerProblem = (
  feePayer: Address | { readonly account: number },
  accounts: AccountsOptions | undefined
): string | undefined => {
  const count = accounts?.count ?? 10
  if (typeof feePayer === "object") {
    if (!Number.isInteger(feePayer.account) || feePayer.account < 0 || feePayer.account >= count) {
      return `account ${feePayer.account} is not one of the ${count} dev accounts`
    }
    return devAddress(accounts, feePayer.account) === undefined
      ? "a dev account by index needs a known mnemonic (anvil's default or a phrase)"
      : undefined
  }
  // With a random or seeded mnemonic the dev accounts are unknown here; anvil reports a payer it lacks the key of.
  if (devAddress(accounts, 0) === undefined) return undefined
  for (let index = 0; index < count; index++) {
    if (devAddress(accounts, index)!.toLowerCase() === feePayer.toLowerCase()) return undefined
  }
  return `${feePayer} is not a dev account; anvil co-signs with the fee payer's key`
}
