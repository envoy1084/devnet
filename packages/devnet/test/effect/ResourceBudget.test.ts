import { assert, describe, it } from "@effect/vitest"
import * as ResourceBudget from "devnet/effect/ResourceBudget"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Scope from "effect/Scope"

describe("ResourceBudget", () => {
  describe("fromCores", () => {
    it("keeps one core for the runner and starts on half the cores", () => {
      assert.deepStrictEqual(ResourceBudget.fromCores({ cores: 1 }), { capacity: 1, concurrentStarts: 1 })
      assert.deepStrictEqual(ResourceBudget.fromCores({ cores: 2 }), { capacity: 1, concurrentStarts: 1 })
      assert.deepStrictEqual(ResourceBudget.fromCores({ cores: 4 }), { capacity: 3, concurrentStarts: 2 })
      assert.deepStrictEqual(ResourceBudget.fromCores({ cores: 11 }), { capacity: 10, concurrentStarts: 5 })
      assert.deepStrictEqual(ResourceBudget.fromCores({ cores: 4, reserved: 0, perCore: 2 }), {
        capacity: 8,
        concurrentStarts: 2
      })
    })
  })

  describe("workers", () => {
    it("fits whole workers and never fewer than one", () => {
      assert.strictEqual(ResourceBudget.workers({ capacity: 10, costPerWorker: 3 }), 3)
      assert.strictEqual(ResourceBudget.workers({ capacity: 3, costPerWorker: 1 }), 3)
      assert.strictEqual(ResourceBudget.workers({ capacity: 1, costPerWorker: 5 }), 1)
    })
  })

  describe("acquire", () => {
    it.effect("holds units until its scope closes", () =>
      Effect.gen(function*() {
        const budget = yield* ResourceBudget.make({ capacity: 2 })
        const first = yield* Scope.make()
        yield* Scope.provide(first)(budget.acquire(2))
        const granted = yield* Deferred.make<void>()

        yield* Effect.forkChild(Effect.scoped(Effect.andThen(budget.acquire(1), Deferred.succeed(granted, undefined))))
        yield* Effect.yieldNow
        const waitedWhileFull = !(yield* Deferred.isDone(granted))
        const availableWhileFull = yield* budget.available
        yield* Scope.close(first, Exit.void)
        yield* Deferred.await(granted)

        assert.isTrue(waitedWhileFull)
        assert.strictEqual(availableWhileFull, 0)
      }))

    it.effect("fails with ResourceExhausted at once when the cost exceeds the capacity", () =>
      Effect.gen(function*() {
        const budget = yield* ResourceBudget.make({ capacity: 2 })

        const error = yield* Effect.flip(Effect.scoped(budget.acquire(3)))

        assert.strictEqual(error.reason._tag, "ResourceExhausted")
        assert.strictEqual(error.message, "resource budget exhausted: requested cost 3, limit 2")
      }))

    it.effect("reports the units free", () =>
      Effect.gen(function*() {
        const budget = yield* ResourceBudget.make({ capacity: 5 })

        const during = yield* Effect.scoped(Effect.andThen(budget.acquire(3), budget.available))

        assert.strictEqual(during, 2)
        assert.strictEqual(yield* budget.available, 5)
      }))
  })

  describe("startSlot", () => {
    it.effect("limits how many sections run at once", () =>
      Effect.gen(function*() {
        const budget = yield* ResourceBudget.make({ capacity: Infinity, concurrentStarts: 1 })
        const first = yield* Scope.make()
        yield* Scope.provide(first)(budget.startSlot)
        const started = yield* Deferred.make<void>()

        yield* Effect.forkChild(Effect.scoped(Effect.andThen(budget.startSlot, Deferred.succeed(started, undefined))))
        yield* Effect.yieldNow
        const waited = !(yield* Deferred.isDone(started))
        yield* Scope.close(first, Exit.void)
        yield* Deferred.await(started)

        assert.isTrue(waited)
      }))
  })

  it.effect("the default budget is unlimited", () =>
    Effect.gen(function*() {
      const budget = yield* ResourceBudget.ResourceBudget

      yield* Effect.scoped(Effect.andThen(budget.acquire(1_000_000), budget.startSlot))

      assert.strictEqual(budget, ResourceBudget.unlimited)
      assert.strictEqual(budget.capacity, Infinity)
    }))

  it.effect("layer provides a budget to the reference", () =>
    Effect.gen(function*() {
      const budget = yield* ResourceBudget.ResourceBudget

      assert.strictEqual(budget.capacity, 3)
      assert.strictEqual(budget.concurrentStarts, 2)
    }).pipe(Effect.provide(ResourceBudget.layer({ capacity: 3, concurrentStarts: 2 }))))
})
