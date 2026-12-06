/**
 * A budget for the processes a devnet runs at once.
 *
 * Every process has a cost in budget units (an anvil with one thread costs 1, Alto 2, Rundler 1), and a budget
 * holds a capacity of units and a number of start slots. Starting a process waits while the budget is full, so a
 * test run on a small CI runner queues its chains instead of overloading the machine and timing out. Without a
 * budget in context the default is unlimited.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Layer from "effect/Layer"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import * as os from "node:os"

import * as DevnetError from "./DevnetError.ts"

const TypeId = "~devnet/effect/ResourceBudget"

/**
 * A capacity of cost units and a number of start slots, shared by the processes that run under it.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface ResourceBudget extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: typeof TypeId
  /** Cost units; `Infinity` is unlimited. */
  readonly capacity: number
  /** How many processes may be starting at once; `Infinity` is unlimited. */
  readonly concurrentStarts: number
  /**
   * Holds `cost` units until the scope closes, waiting while they are not free. Fails at once with
   * `ResourceExhausted` when `cost` exceeds the whole capacity, since it could never be granted.
   */
  readonly acquire: (cost: number) => Effect.Effect<void, DevnetError.DevnetError, Scope.Scope>
  /** Holds one start slot until the scope closes, waiting while every slot is taken. */
  readonly startSlot: Effect.Effect<void, never, Scope.Scope>
  /** The units free right now. */
  readonly available: Effect.Effect<number>
}

/**
 * Checks whether a value is a `ResourceBudget`.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isResourceBudget = (u: unknown): u is ResourceBudget => Predicate.hasProperty(u, TypeId)

const Proto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  toJSON(this: ResourceBudget) {
    return { _id: "ResourceBudget", capacity: this.capacity, concurrentStarts: this.concurrentStarts }
  }
}

const exhausted = (capacity: number, cost: number) =>
  new DevnetError.DevnetError({
    module: "ResourceBudget",
    method: "acquire",
    reason: new DevnetError.ResourceExhausted({ resource: "Cost", limit: capacity, requested: cost })
  })

const makeUnsafe = (capacity: number, concurrentStarts: number): ResourceBudget => {
  const units = Number.isFinite(capacity) ? Semaphore.makeUnsafe(capacity) : undefined
  const starts = Number.isFinite(concurrentStarts) ? Semaphore.makeUnsafe(concurrentStarts) : undefined
  let used = 0

  const self = Object.create(Proto)
  self.capacity = capacity
  self.concurrentStarts = concurrentStarts
  self.acquire = (cost: number): Effect.Effect<void, DevnetError.DevnetError, Scope.Scope> => {
    if (cost > capacity) return Effect.fail(exhausted(capacity, cost))
    if (units === undefined || cost <= 0) return Effect.void
    return Effect.acquireRelease(
      Effect.tap(units.take(cost), () => Effect.sync(() => (used += cost))),
      () => Effect.andThen(Effect.sync(() => (used -= cost)), units.release(cost))
    ).pipe(Effect.asVoid)
  }
  self.startSlot = starts === undefined ? Effect.void : starts.takeScoped(1)
  self.available = Effect.sync(() => capacity - used)
  return self
}

/**
 * Creates a budget of `capacity` cost units and `concurrentStarts` start slots (unlimited by default).
 *
 * **Gotchas**
 *
 * Costs are whole units. A process whose cost exceeds the capacity fails at once rather than waiting forever.
 *
 * @see {@link fromCores} for a capacity derived from the machine
 * @see {@link layer} for providing it
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const make = (options: {
  readonly capacity: number
  readonly concurrentStarts?: number | undefined
}): Effect.Effect<ResourceBudget> =>
  Effect.sync(() => makeUnsafe(options.capacity, options.concurrentStarts ?? Infinity))

/**
 * A budget without limits: every request is granted at once.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const unlimited: ResourceBudget = makeUnsafe(Infinity, Infinity)

/**
 * The budget processes run under, unlimited unless provided.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const ResourceBudget: Context.Reference<ResourceBudget> = Context.Reference<ResourceBudget>(
  "devnet/ResourceBudget",
  { defaultValue: () => unlimited }
)

/**
 * Provides a new budget as the `ResourceBudget` reference.
 *
 * **Example** (Limiting processes to the machine's cores)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { ResourceBudget } from "devnet/effect"
 *
 * declare const tests: Effect.Effect<void>
 *
 * tests.pipe(Effect.provide(ResourceBudget.layer(ResourceBudget.fromCores())))
 * ```
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layer = (options: {
  readonly capacity: number
  readonly concurrentStarts?: number | undefined
}): Layer.Layer<never> => Layer.effect(ResourceBudget, make(options))

/**
 * Returns a capacity and start-slot count for a machine: one unit per core, keeping `reserved` cores (1 by
 * default) for the test runner itself, and starts limited to half the cores.
 *
 * **Example** (Planning for an 8-core machine)
 *
 * ```ts import.meta.vitest
 * import { ResourceBudget } from "devnet/effect"
 *
 * ResourceBudget.fromCores({ cores: 8 }) // => { capacity: 7, concurrentStarts: 4 }
 * ResourceBudget.fromCores({ cores: 1 }) // => { capacity: 1, concurrentStarts: 1 }
 * ```
 *
 * @stability unstable
 * @category utilities
 * @since 0.0.1
 */
export const fromCores = (options?: {
  readonly cores?: number | undefined
  readonly reserved?: number | undefined
  readonly perCore?: number | undefined
}): { readonly capacity: number; readonly concurrentStarts: number } => {
  const cores = options?.cores ?? os.availableParallelism()
  const reserved = options?.reserved ?? 1
  const perCore = options?.perCore ?? 1
  return {
    capacity: Math.max(1, Math.floor((cores - reserved) * perCore)),
    concurrentStarts: Math.max(1, Math.floor(cores / 2))
  }
}

/**
 * Returns how many workers fit in a capacity when each needs `costPerWorker` units, and at least one.
 *
 * **Example** (Workers for a two-chain devnet)
 *
 * ```ts import.meta.vitest
 * import { ResourceBudget } from "devnet/effect"
 *
 * ResourceBudget.workers({ capacity: 7, costPerWorker: 2 }) // => 3
 * ResourceBudget.workers({ capacity: 1, costPerWorker: 4 }) // => 1
 * ```
 *
 * @stability unstable
 * @category utilities
 * @since 0.0.1
 */
export const workers = (options: { readonly capacity: number; readonly costPerWorker: number }): number =>
  Math.max(1, Math.floor(options.capacity / Math.max(options.costPerWorker, Number.EPSILON)))
