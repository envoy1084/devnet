# devnet/effect/ResourceBudget

A budget for the processes a devnet runs at once.

Every process has a cost in budget units (an anvil with one thread costs 1, Alto 2, Rundler 1), and a budget
holds a capacity of units and a number of start slots. Starting a process waits while the budget is full, so a
test run on a small CI runner queues its chains instead of overloading the machine and timing out. Without a
budget in context the default is unlimited.

```ts
import { ResourceBudget } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constants](#constants) · [Constructors](#constructors) · [Guards](#guards) · [Layers](#layers) · [Models](#models) · [References](#references) · [Utils](#utils)

## Constants

### unlimited

Since 0.0.1. Stability: unstable.

A budget without limits: every request is granted at once.

```ts
declare const unlimited: ResourceBudget
```

## Constructors

### make

Since 0.0.1. Stability: unstable.

Creates a budget of `capacity` cost units and `concurrentStarts` start slots (unlimited by default).

**Gotchas**

Costs are whole units. A process whose cost exceeds the capacity fails at once rather than waiting forever.

```ts
declare function make(
  options: { readonly capacity: number; readonly concurrentStarts?: number | undefined }
): Effect.Effect<ResourceBudget>
```

**See also**

- [`fromCores`](ResourceBudget.md#fromcores) for a capacity derived from the machine
- [`layer`](ResourceBudget.md#layer) for providing it

## Guards

### isResourceBudget

Since 0.0.1. Stability: unstable.

Checks whether a value is a `ResourceBudget`.

```ts
declare function isResourceBudget(u: unknown): u is ResourceBudget
```

## Layers

### layer

Since 0.0.1. Stability: unstable.

Provides a new budget as the `ResourceBudget` reference.

```ts
declare function layer(
  options: { readonly capacity: number; readonly concurrentStarts?: number | undefined }
): Layer.Layer<never>
```

**Example** (Limiting processes to the machine's cores)

```ts
import { ResourceBudget } from "devnet/effect"
import { Effect } from "effect"

declare const tests: Effect.Effect<void>

tests.pipe(Effect.provide(ResourceBudget.layer(ResourceBudget.fromCores())))
```

## Models

### ResourceBudget (type)

Since 0.0.1. Stability: unstable.

A capacity of cost units and a number of start slots, shared by the processes that run under it.

```ts
interface ResourceBudget extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: typeof TypeId
  readonly capacity: number
  readonly concurrentStarts: number
  readonly acquire: (cost: number) => Effect.Effect<void, DevnetError.DevnetError, Scope.Scope>
  readonly startSlot: Effect.Effect<void, never, Scope.Scope>
  readonly available: Effect.Effect<number>
}
```

**Members**

- `capacity`: Cost units; `Infinity` is unlimited.
- `concurrentStarts`: How many processes may be starting at once; `Infinity` is unlimited.
- `acquire`: Holds `cost` units until the scope closes, waiting while they are not free. Fails at once with
  `ResourceExhausted` when `cost` exceeds the whole capacity, since it could never be granted.
- `startSlot`: Holds one start slot until the scope closes, waiting while every slot is taken.
- `available`: The units free right now.

## References

### ResourceBudget

Since 0.0.1. Stability: unstable.

The budget processes run under, unlimited unless provided.

```ts
declare const ResourceBudget: Context.Reference<ResourceBudget>
```

## Utils

### fromCores

Since 0.0.1. Stability: unstable.

Returns a capacity and start-slot count for a machine: one unit per core, keeping `reserved` cores (1 by
default) for the test runner itself, and starts limited to half the cores.

```ts
declare function fromCores(
  options?: {
    readonly cores?: number | undefined
    readonly reserved?: number | undefined
    readonly perCore?: number | undefined
  }
): { readonly capacity: number; readonly concurrentStarts: number }
```

**Example** (Planning for an 8-core machine)

```ts
import { ResourceBudget } from "devnet/effect"

ResourceBudget.fromCores({ cores: 8 }) // => { capacity: 7, concurrentStarts: 4 }
ResourceBudget.fromCores({ cores: 1 }) // => { capacity: 1, concurrentStarts: 1 }
```

### workers

Since 0.0.1. Stability: unstable.

Returns how many workers fit in a capacity when each needs `costPerWorker` units, and at least one.

```ts
declare function workers(options: { readonly capacity: number; readonly costPerWorker: number }): number
```

**Example** (Workers for a two-chain devnet)

```ts
import { ResourceBudget } from "devnet/effect"

ResourceBudget.workers({ capacity: 7, costPerWorker: 2 }) // => 3
ResourceBudget.workers({ capacity: 1, costPerWorker: 4 }) // => 1
```
