# devnet/effect/Family

Chain families: what kind of chain anvil emulates.

A family decides anvil's network flag (`--network optimism`, `--celo`), the hardfork names a chain may ask for,
what devnet features it supports (account abstraction, deposits, Tempo transactions), its defaults (block
interval, base fee) and the viem chain template clients are built from. Each family also lists its caveats:
where anvil's emulation differs from the real chain. Presets pin a real chain's id and hardfork on top of a
family.

```ts
import { Family } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constants](#constants) · [Constructors](#constructors) · [Guards](#guards) · [Models](#models) · [Namespaces](#namespaces)

## Constants

### base

Since 0.0.1. Stability: unstable.

Base (`--network base`), available in release builds of anvil only.

```ts
declare const base: Family<"base", Hardfork.Base, never, "aa" | "deposit" | "eip7702">
```

### celo

Since 0.0.1. Stability: unstable.

Celo (`--celo`), on Ethereum hardforks.

```ts
declare const celo: Family<
  "celo",
  Hardfork.Ethereum,
  Hardfork.EthereumAlias,
  "aa" | "blobs" | "eip7702" | "feeCurrency"
>
```

### ethereum

Since 0.0.1. Stability: unstable.

Ethereum: anvil's default network.

```ts
declare const ethereum: Family<"ethereum", Hardfork.Ethereum, Hardfork.EthereumAlias, "aa" | "blobs" | "eip7702">
```

### monad

Since 0.0.1. Stability: unstable.

Monad (`--network monad`), available in release builds of anvil only.

```ts
declare const monad: Family<"monad", Hardfork.Monad, never, "aa" | "eip7702">
```

### opStack

Since 0.0.1. Stability: unstable.

OP Stack chains (`--network optimism`).

```ts
declare const opStack: Family<"opStack", Hardfork.OpStack, never, "aa" | "deposit" | "eip7702">
```

### presets

Since 0.0.1. Stability: unstable.

Real chains with a pinned chain id and hardfork: the upgrade active on each chain's mainnet as of December 2026,
with its source in `source`.

**Details**

Superchain members are pinned from their superchain-registry configs. An EVM-equivalent chain is pinned to the
Ethereum hardfork whose EVM it matches; its own precompiles and system contracts are not emulated. Mantle runs
Osaka's EVM on OP rules up to Jovian, so its pin follows the EVM. Arbitrum can only be forked.

```ts
const presets = {
  unichain: preset({
    name: "unichain",
    family: opStack,
    hardfork: "karst",
    viemChain: chains.unichain,
    source:
      "https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/configs/mainnet/unichain.toml"
  }),
  ink: preset({
    name: "ink",
    family: opStack,
    hardfork: "karst",
    viemChain: chains.ink,
    source: "https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/configs/mainnet/ink.toml"
  }),
  worldchain: preset({
    name: "worldchain",
    family: opStack,
    hardfork: "karst",
// … 69 more lines
```

### tempo

Since 0.0.1. Stability: unstable.

Tempo (`--network tempo`), with Tempo transactions. anvil's own fee model is kept.

```ts
declare const tempo: Family<"tempo", Hardfork.Tempo, never, "tempoTransactions" | "eip7702">
```

## Constructors

### custom

Since 0.0.1. Stability: unstable.

A family for another chain: anvil emulates it as `base` (Ethereum by default), and clients use `chain` as their
template.

```ts
declare function custom<
  F extends Family.Any = Family<"ethereum", Hardfork.Ethereum, Hardfork.EthereumAlias, "eip7702" | "aa" | "blobs">
>(
  options: { readonly chain: Chain; readonly base?: F | undefined }
): Family<"custom", Family.HardforkOf<F>, Family.AliasOf<F>, Family.CapabilitiesOf<F>>
```

## Guards

### isFamily

Since 0.0.1. Stability: unstable.

Checks whether a value is a `Family`.

```ts
declare function isFamily(u: unknown): u is Family.Any
```

### isPreset

Since 0.0.1. Stability: unstable.

Checks whether a value is a `Preset`.

```ts
declare function isPreset(u: unknown): u is Preset
```

## Models

### Capability

Since 0.0.1. Stability: unstable.

A devnet feature a family supports: `aa` (account abstraction), `deposit` (OP deposits), `blobs`, `eip7702`,
`tempoTransactions` and `feeCurrency` (Celo fee currencies).

```ts
type Capability = "aa" | "deposit" | "blobs" | "eip7702" | "tempoTransactions" | "feeCurrency"
```

### Caveat

Since 0.0.1. Stability: unstable.

A known difference between anvil's emulation and the real chain.

```ts
interface Caveat {
  readonly id: string
  readonly description: string
}
```

### Family (type)

Since 0.0.1. Stability: unstable.

A chain family.

```ts
interface Family<
  out Name extends string = string,
  out Hardforks extends string = string,
  out Aliases extends string = never,
  out Capabilities extends Capability = Capability
> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: {
    readonly _Hardforks: Types.Covariant<Hardforks>
    readonly _Aliases: Types.Covariant<Aliases>
    readonly _Capabilities: Types.Covariant<Capabilities>
  }
  readonly name: Name
  readonly network: Network
  readonly hardforkNamespace: Hardfork.Namespace
  readonly opFamily: boolean
  readonly capabilities: ReadonlyArray<Capabilities>
  readonly caveats: ReadonlyArray<Caveat>
  readonly defaults: {
    readonly chainId: number
    readonly blockTimeSeconds: number
    readonly baseFee: bigint | undefined
  }
  readonly viemChain: Chain
}
```

**Members**

- `network`: What anvil's `--network` (or `--celo`) gets.
- `opFamily`: OP Stack chains get L2 client actions, and their parents L1 actions.
- `viemChain`: The viem chain clients start from; the devnet sets its id and RPC URLs.

### Preset

Since 0.0.1. Stability: unstable.

A real chain on top of a family: its chain id and a pinned hardfork.

```ts
interface Preset<out F extends Family.Any = Family.Any, out ForkOnly extends boolean = boolean>
  extends Pipeable.Pipeable, Inspectable.Inspectable
{
  readonly [PresetTypeId]: typeof PresetTypeId
  readonly name: string
  readonly family: F
  readonly chainId: number
  readonly hardfork: Family.HardforkOf<F>
  readonly viemChain: Chain
  readonly forkOnly: ForkOnly
  readonly source: string
  readonly caveats: ReadonlyArray<Caveat>
}
```

**Members**

- `forkOnly`: The chain can only be forked, not started empty, because anvil cannot emulate it from genesis.
- `source`: Where the pinned hardfork comes from: the chain's own upgrade record.

## Namespaces

### Family (namespace)

Since 0.0.1. Stability: unstable.

Type-level helpers for `Family`.

#### Family.AliasOf

Since 0.0.1. Stability: stable.

The hardfork aliases of a family.

```ts
type AliasOf<F> = F extends Family<string, string, infer A, Capability> ? A : never
```

#### Family.Any

Since 0.0.1. Stability: stable.

Any family.

```ts
type Any = Family<string, string, string, Capability>
```

#### Family.CapabilitiesOf

Since 0.0.1. Stability: stable.

The capabilities of a family.

```ts
type CapabilitiesOf<F> = F extends Family<string, string, string, infer C> ? C : never
```

#### Family.HardforkInput

Since 0.0.1. Stability: stable.

What a chain of a family accepts as its hardfork.

```ts
type HardforkInput<F> = Hardfork.Input<HardforkOf<F>, AliasOf<F>>
```

#### Family.HardforkOf

Since 0.0.1. Stability: stable.

The hardfork names of a family.

```ts
type HardforkOf<F> = F extends Family<string, infer H, string, Capability> ? H : never
```
