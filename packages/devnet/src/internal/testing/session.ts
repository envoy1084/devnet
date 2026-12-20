/**
 * A test session in the main process: the slots, the control channel and the descriptor workers receive, with
 * the two watch-mode moves, back to the baseline and rebuild.
 *
 * @since 0.0.1
 */
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import * as Crypto from "node:crypto"
import * as Os from "node:os"

import * as Devnet from "../../effect/Devnet.ts"
import type * as DevnetError from "../../effect/DevnetError.ts"
import { formatFailure } from "../formatError.ts"
import { budgetOf, type BudgetOptions } from "./budget.ts"
import { serveControl } from "./control.ts"
import type { Descriptor } from "./descriptor.ts"
import { pendingSlots, type Slot, startSlots, type StartupProgress } from "./slots.ts"

/**
 * The options of a session: its id, the slot count (the worker budget by default), how the budget is sized, where log
 * files go, and how long the first start of every slot may take.
 */
interface SessionOptions {
  /** The session's id, part of its log paths; a random one by default. */
  readonly session?: string | undefined
  readonly slots?: number | undefined
  readonly budget?: BudgetOptions | undefined
  readonly logsDir: string
  /** Milliseconds; when they pass, the session fails with an error naming each slot still starting. */
  readonly startupTimeout: number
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
    const session = options.session ?? Crypto.randomUUID()
    const token = Crypto.randomBytes(32).toString("hex")
    const count = options.slots ?? budgetOf(devnet, options.budget)
    let generation = 0
    const progress: StartupProgress = new Map()
    // Every declaration a session starts needs what the first one needs (a rebuild re-imports the same module).
    const start = (declaration: Devnet.Devnet.Any) =>
      startSlots(declaration, {
        count,
        logsDir: `${options.logsDir}/${session}/${generation}`,
        concurrency: Os.availableParallelism(),
        progress
      }) as Effect.Effect<ReadonlyArray<Slot>, DevnetError.DevnetError, Devnet.Requirements<D> | Scope.Scope>
    let fingerprint = Devnet.fingerprint(devnet)
    let slots = yield* start(devnet).pipe(
      Effect.timeoutOrElse({
        duration: Duration.millis(options.startupTimeout),
        orElse: () =>
          Effect.die(
            Object.assign(new Error(`the devnet slots did not start within ${options.startupTimeout} ms`), {
              pending: pendingSlots(progress, count)
            })
          )
      })
    )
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

/**
 * The error a host throws when its session could not start: why, each cause, the output of a process that crashed,
 * each slot still starting when the start timed out, and where the slot logs are.
 *
 * @internal
 */
export const startupError = (error: unknown, options: {
  readonly slots: number
  readonly logsDir: string
  readonly session: string
}): Error => {
  const [first, ...causes] = formatFailure(error)
  const pending = (error as { readonly pending?: ReadonlyArray<string> } | undefined)?.pending ?? []
  return new Error(
    [
      `devnet: the global setup could not start ${options.slots} slot(s): ${first!.replace(/^devnet: /, "")}`,
      ...causes,
      ...pending.map((line) => `  ${line}`),
      `  slot logs: ${options.logsDir}/${options.session}/0`
    ].join("\n"),
    { cause: error }
  )
}
