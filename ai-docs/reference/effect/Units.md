# devnet/effect/Units

Units for anvil options, as branded numbers.

anvil mixes units across its flags: `--block-time` takes seconds and allows fractions, `--timeout` takes
milliseconds, `--balance` takes whole ether and `--gas-price` takes wei. The brands make each option ask for its
unit, so a value in the wrong unit is a type error rather than a chain that runs a thousand times too slow.

```ts
import { Units } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Models](#models)

## Constructors

### Ether

Since 0.0.1. Stability: unstable.

Brands a bigint as `Ether`, throwing when it is negative or does not fit in 64 bits.

```ts
declare function Ether(unbranded: bigint): Ether
```

**Example** (Funding dev accounts)

```ts
import { Units } from "devnet/effect"

Units.Ether.is(BigInt(1_000_000)) // => true
Units.Ether.is(BigInt(2) ** BigInt(64)) // => false
```

### Millis

Since 0.0.1. Stability: unstable.

Brands a number as `Millis`, throwing when it is not a non-negative integer.

```ts
declare function Millis(unbranded: number): Millis
```

### Seconds

Since 0.0.1. Stability: unstable.

Brands a number as `Seconds`, throwing when it is not finite and positive.

```ts
declare function Seconds(unbranded: number): Seconds
```

**Example** (Seconds for interval mining)

```ts
import { Units } from "devnet/effect"

Units.Seconds(2) // => 2
Units.Seconds.is(0) // => false
```

### Wei

Since 0.0.1. Stability: unstable.

Brands a bigint as `Wei`, throwing when it is negative.

```ts
declare function Wei(unbranded: bigint): Wei
```

## Models

### Ether (type)

Since 0.0.1. Stability: unstable.

A whole amount of ether, from 0 to 2^64 − 1, as anvil's `--balance` and `--fund-accounts` parse it.

```ts
type Ether = Brand.Branded<bigint, "Ether">
```

### Millis (type)

Since 0.0.1. Stability: unstable.

A whole, non-negative number of milliseconds.

```ts
type Millis = Brand.Branded<number, "Millis">
```

### Seconds (type)

Since 0.0.1. Stability: unstable.

A positive, finite number of seconds; fractions are allowed where anvil accepts them.

```ts
type Seconds = Brand.Branded<number, "Seconds">
```

### Wei (type)

Since 0.0.1. Stability: unstable.

A non-negative amount of wei.

```ts
type Wei = Brand.Branded<bigint, "Wei">
```
