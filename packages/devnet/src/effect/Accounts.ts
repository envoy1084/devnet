/**
 * Accounts for tests: a key of its own per test, funded without a transaction.
 *
 * Tests that share dev accounts share their nonces and balances. `derive` gives each label (a test's name) its own
 * key, the same in every run of the same devnet, funded on the chains it needs. Keys are domain-separated, so they
 * never collide with dev accounts or keys devnet derives for other purposes.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type { PrivateKeyAccount } from "viem/accounts"

import * as Devnet from "./Devnet.ts"
import type * as DevnetError from "./DevnetError.ts"
import * as Internal from "./internal/accounts.ts"
import type { DevnetServiceId } from "./internal/surface.ts"

/**
 * The options of `derive`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type DeriveOptions<Name extends string = string> = Internal.DeriveOptions<Name>

/**
 * Derives a key for a label and funds it (100 ether on every chain by default).
 *
 * **Example** (A key per test)
 *
 * ```ts
 * const alice = yield* Accounts.derive(Local, "transfers: alice")
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const derive = <D extends Devnet.Devnet.Any>(
  devnet: D,
  label: string,
  options?: DeriveOptions<Devnet.Devnet.ChainName<D>>
): Effect.Effect<PrivateKeyAccount, DevnetError.DevnetError, DevnetServiceId<Devnet.Devnet.Identifier<D>>> =>
  Effect.flatMap(Devnet.tag(devnet), (handle) => Internal.derive(handle as never, label, options))
