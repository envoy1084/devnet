/**
 * A test session in the main process: the slots, the control channel and the descriptor workers receive, with
 * the two watch-mode moves, back to the baseline and rebuild.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import * as Crypto from "node:crypto"
import * as Os from "node:os"

import * as Devnet from "../../effect/Devnet.ts"
import type * as DevnetError from "../../effect/DevnetError.ts"
import type { Descriptor } from "../../vitest/descriptor.ts"
import { budgetOf, type BudgetOptions } from "./budget.ts"
import { serveControl } from "./control.ts"
import { type Slot, startSlots } from "./slots.ts"

/**
 * The options of a session: the slot count (the worker budget by default), how the budget is sized, and where log
 * files go.
 *
 * @internal
 */
export interface SessionOptions {
  readonly slots?: number | undefined
  readonly budget?: BudgetOptions | undefined
  readonly logsDir: string
}

/**
 * A running session.
 *
 * @internal
 */
export interface Session {
  readonly descriptor: () => Descriptor
  readonly slots: () => ReadonlyArray<Slot>
  /** Reverts every slot to its baseline, at once. */
  readonly baseline: Effect.Effect<void, DevnetError.DevnetError>
  /** Closes every slot and starts new ones for `devnet`, with a new fingerprint. */
  readonly rebuild: <D extends Devnet.Devnet.Any>(
    devnet: D
  ) => Effect.Effect<void, DevnetError.DevnetError, Devnet.Requirements<D> | Scope.Scope>
}

/**
 * Starts the slots and the control channel; both stop when the scope closes.
 *
 * @internal
 */
export const startSession = <D extends Devnet.Devnet.Any>(
  devnet: D,
  options: SessionOptions
): Effect.Effect<Session, DevnetError.DevnetError, Devnet.Requirements<D> | Scope.Scope> =>
  Effect.gen(function*() {
    const session = Crypto.randomUUID()
    const token = Crypto.randomBytes(32).toString("hex")
    const count = options.slots ?? budgetOf(devnet, options.budget)
    let generation = 0
    // Every declaration a session starts needs what the first one needs (a rebuild re-imports the same module).
    const start = (declaration: Devnet.Devnet.Any) =>
      startSlots(declaration, {
        count,
        logsDir: `${options.logsDir}/${session}/${generation}`,
        concurrency: Os.availableParallelism()
      }) as Effect.Effect<ReadonlyArray<Slot>, DevnetError.DevnetError, Devnet.Requirements<D> | Scope.Scope>
    let fingerprint = Devnet.fingerprint(devnet)
    let slots = yield* start(devnet)
    const url = yield* serveControl(() => slots, token)
    return {
      slots: () => slots,
      descriptor: () => ({
        version: 1,
        session,
        fingerprint,
        control: { url, token },
        reportsDir: `${options.logsDir}/reports`,
        slots: slots.map((slot) => ({ poolId: slot.poolId, manifest: slot.manifest, logFile: slot.logFile }))
      }),
      baseline: Effect.suspend(() =>
        Effect.forEach(slots, (slot) => Effect.andThen(Effect.sync(() => slot.snapshots.clear()), slot.handle.reset), {
          concurrency: "unbounded",
          discard: true
        })
      ),
      rebuild: (next) =>
        Effect.gen(function*() {
          yield* Effect.forEach(slots, (slot) => slot.close, { concurrency: "unbounded", discard: true })
          generation++
          slots = yield* start(next)
          fingerprint = Devnet.fingerprint(next)
        }) as never
    } satisfies Session
  })
