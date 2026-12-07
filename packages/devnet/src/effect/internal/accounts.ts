/**
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import { encodePacked, keccak256, parseEther, stringToHex } from "viem"
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts"

import type * as Chain from "../Chain.ts"
import type * as DevnetError from "../DevnetError.ts"

/**
 * The options of `derive`: which key of a label (`index`), and where to fund it with how much ether (100 on every
 * chain by default; `false` for none).
 *
 * @since 0.0.1
 */
export interface DeriveOptions<Name extends string = string> {
  readonly index?: number | undefined
  readonly fund?:
    | false
    | { readonly chains?: ReadonlyArray<Name> | undefined; readonly ether?: bigint | undefined }
    | undefined
}

/**
 * A key of its own for a label, the same in every run of the same devnet: keccak256 of a domain tag, the devnet's
 * seed, the label and the index. Funding sets balances, without a transaction or a block.
 *
 * @internal
 */
export const derive = (
  devnet: { readonly identifier: string; readonly chains: Readonly<Record<string, Chain.Handle>> },
  label: string,
  options: DeriveOptions = {}
): Effect.Effect<PrivateKeyAccount, DevnetError.DevnetError> =>
  Effect.gen(function*() {
    const seed = keccak256(stringToHex(`devnet/${devnet.identifier}`))
    const key = keccak256(
      encodePacked(["string", "bytes32", "string", "uint32"], ["devnet/account", seed, label, options.index ?? 0])
    )
    const account = privateKeyToAccount(key)
    if (options.fund !== false) {
      const names = options.fund?.chains ?? Object.keys(devnet.chains)
      const ether = options.fund?.ether ?? parseEther("100")
      yield* Effect.forEach(names, (name) => devnet.chains[name]!.fund({ address: account.address, ether }), {
        concurrency: "unbounded",
        discard: true
      })
    }
    return account
  })
