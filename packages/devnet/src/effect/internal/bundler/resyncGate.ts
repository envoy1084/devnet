/**
 * When a bundler process catches up after a revert: lazily, before its next use. A devnet reverts participants
 * before its chains, so a bundler resynced during the revert would read the chain as it was before it (a restarted
 * Rundler would sign with a nonce the revert then undoes); by its next use the chain has reverted.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Semaphore from "effect/Semaphore"

import type * as DevnetError from "../../DevnetError.ts"

/**
 * Tracks whether a bundler was used since the last revert and runs its resync once before the next use.
 *
 * @internal
 */
export interface ResyncGate {
  /** Marks the bundler as used. */
  readonly touch: () => void
  /** The participant's revert: a bundler used since the last revert is due a resync. */
  readonly revert: Effect.Effect<void>
  /** Runs a due resync (once, even under concurrent callers); call before every use. */
  readonly ready: Effect.Effect<void, DevnetError.DevnetError>
}

/**
 * A gate around `resync`.
 *
 * @internal
 */
export const makeResyncGate = (
  resync: Effect.Effect<void, DevnetError.DevnetError>
): Effect.Effect<ResyncGate> =>
  Effect.map(Semaphore.make(1), (lock) => {
    let touched = false
    let due = false
    return {
      touch: () => {
        touched = true
      },
      revert: Effect.sync(() => {
        if (touched) due = true
        touched = false
      }),
      ready: lock.withPermit(Effect.suspend(() => {
        if (!due) return Effect.void
        due = false
        return resync
      }))
    }
  })
