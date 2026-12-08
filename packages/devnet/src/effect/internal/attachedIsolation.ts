/**
 * How an attached devnet isolates, chosen by whoever attaches it (a test runner): not at all, or through the process
 * that owns the devnet.
 *
 * @since 0.0.1
 */
import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"

import type * as DevnetError from "../DevnetError.ts"
import type { SnapshotValue } from "./snapshotStore.ts"

/**
 * Isolation done by the process that owns the devnet, where every participant lives.
 *
 * @internal
 */
export interface OwnerIsolation {
  readonly _tag: "Owner"
  /** Snapshots the devnet, or only `chain` when given. */
  readonly snapshot: (chain: string | undefined) => Effect.Effect<SnapshotValue, DevnetError.DevnetError>
  readonly revert: (snapshot: SnapshotValue) => Effect.Effect<void, DevnetError.DevnetError>
  readonly reset: Effect.Effect<void, DevnetError.DevnetError>
}

/**
 * `None` (the default): snapshots fail with `Unsupported`. `Owner`: they go to the owning process.
 *
 * @internal
 */
export type AttachedIsolation = { readonly _tag: "None" } | OwnerIsolation

/**
 * The isolation of devnets attached in its scope (`Devnet.layerAttach`), read when the devnet attaches.
 *
 * @internal
 */
export const AttachedIsolation: Context.Reference<AttachedIsolation> = Context.Reference<AttachedIsolation>(
  "devnet/Devnet/AttachedIsolation",
  { defaultValue: () => ({ _tag: "None" }) }
)
