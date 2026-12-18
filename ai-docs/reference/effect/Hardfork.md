# devnet/effect/Hardfork

Hardforks per chain family, as anvil names them.

Every family has its own hardfork names (`prague` on Ethereum, `karst` on OP Stack, `T13` on Tempo), and anvil
picks a default that changes between releases when no hardfork is given. devnet always passes one: a name of the
chain's family, an alias such as `pectra`, or `"mainnet"`, which a table versioned with anvil resolves to the fork
the network's main chain runs. `latest` is rejected, as anvil does.

```ts
import { Hardfork } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constants](#constants) · [Constructors](#constructors) · [Getters](#getters) · [Models](#models)

## Constants

### tables

Since 0.0.1. Stability: unstable.

Every hardfork table devnet ships, newest last.

```ts
declare const tables: ReadonlyArray<Table>
```

## Constructors

### resolve

Since 0.0.1. Stability: unstable.

Resolves what a chain asked for (a name in any letter case, an alias, or `"mainnet"`) to a hardfork of its
namespace and the `--hardfork` value anvil takes.

**Details**

The name part of the flag is lowercased, as anvil parses it. `latest`, an unknown name, or a name of another
family fails with `InvalidConfig`, listing the valid names.

```ts
declare function resolve(
  options: { readonly namespace: Namespace; readonly input: string; readonly table: Table }
): Result.Result<Resolved, DevnetError.DevnetError>
```

**Example** (Resolving "mainnet" and an alias)

```ts
import { Hardfork } from "devnet/effect"
import { Result } from "effect"

const table = Hardfork.tables[0]!
const mainnet = Hardfork.resolve({ namespace: "ethereum", input: "mainnet", table })
const pectra = Hardfork.resolve({ namespace: "ethereum", input: "pectra", table })

Result.map(mainnet, (fork) => fork.flag) // => Result.succeed("ethereum:bpo2")
Result.map(pectra, (fork) => fork.name) // => Result.succeed("prague")
```

## Getters

### names

Since 0.0.1. Stability: unstable.

Returns the hardfork names of a namespace, oldest first.

```ts
declare function names(namespace: Namespace, table?: Table): ReadonlyArray<string>
```

### tableFor

Since 0.0.1. Stability: unstable.

Returns the table for an anvil version: its own minor version's table, or the newest table for a newer anvil
(`exact: false`). Versions older than 1.10 fail with `VersionUnsupported`.

```ts
declare function tableFor(
  version: SemVer.SemVer
): Result.Result<{ readonly table: Table; readonly exact: boolean }, DevnetError.DevnetError>
```

## Models

### Base

Since 0.0.1. Stability: unstable.

Base upgrades.

```ts
type Base =
  | "bedrock"
  | "regolith"
  | "canyon"
  | "delta"
  | "ecotone"
  | "fjord"
  | "granite"
  | "holocene"
  | "pectrablobschedule"
  | "isthmus"
  | "jovian"
  | "azul"
  | "beryl"
  | "cobalt"
  | "denim"
  | "everest"
  | "zenith"
```

### Ethereum

Since 0.0.1. Stability: unstable.

Ethereum hardforks, as anvil parses them.

```ts
type Ethereum =
  | "frontier"
  | "homestead"
  | "dao"
  | "tangerine"
  | "spuriousdragon"
  | "byzantium"
  | "constantinople"
  | "petersburg"
  | "istanbul"
  | "muirglacier"
  | "berlin"
  | "london"
  | "arrowglacier"
  | "grayglacier"
  | "paris"
  | "shanghai"
  | "cancun"
  | "prague"
  | "osaka"
  | "bpo1"
  | "bpo2"
  | "bpo3"
  | "bpo4"
  | "bpo5"
  | "amsterdam"
```

### EthereumAlias

Since 0.0.1. Stability: unstable.

Common names of Ethereum hardforks: `merge` is `paris`, `pectra` is `prague`, and so on.

```ts
type EthereumAlias = "merge" | "shapella" | "dencun" | "pectra" | "fusaka" | "glamsterdam"
```

### Input

Since 0.0.1. Stability: unstable.

What a chain accepts as its hardfork: one of its family's names or aliases, or `"mainnet"`.

```ts
type Input<Names extends string, Aliases extends string = never> = Names | Aliases | "mainnet"
```

### Monad

Since 0.0.1. Stability: unstable.

Monad hardforks.

```ts
type Monad = "MonadEight" | "MonadNine" | "MonadTen" | "MonadNext"
```

### Namespace

Since 0.0.1. Stability: unstable.

The hardfork namespaces of anvil's `--hardfork <namespace>:<name>`.

```ts
type Namespace = "ethereum" | "optimism" | "base" | "tempo" | "monad"
```

### OpStack

Since 0.0.1. Stability: unstable.

OP Stack hardforks.

```ts
type OpStack =
  | "bedrock"
  | "regolith"
  | "canyon"
  | "ecotone"
  | "fjord"
  | "granite"
  | "holocene"
  | "isthmus"
  | "jovian"
  | "karst"
  | "lagoon"
```

### Resolved

Since 0.0.1. Stability: unstable.

A hardfork resolved for one anvil version.

```ts
interface Resolved {
  readonly namespace: Namespace
  readonly name: string
  readonly flag: string
  readonly requested: string
  readonly experimental: boolean
  readonly table: string
}
```

**Members**

- `name`: The canonical name, such as `"bpo2"` or `"T13"`.
- `flag`: The `--hardfork` value, such as `"ethereum:bpo2"`.
- `requested`: What was asked for, such as `"mainnet"` or `"pectra"`.
- `table`: The anvil minor version of the table, such as `"1.10"`.

### Table

Since 0.0.1. Stability: unstable.

The hardforks one anvil minor version knows, per namespace.

```ts
interface Table {
  readonly anvil: string
  readonly families: {
    readonly [N in Namespace]: {
      readonly names: ReadonlyArray<string>
      readonly mainnet: string
      readonly anvilDefault: string
      readonly experimental: ReadonlyArray<string>
      readonly aliases: Readonly<Record<string, string>>
    }
  }
}
```

**Members**

- `anvil`: The anvil minor version, such as `"1.10"`.

### Tempo

Since 0.0.1. Stability: unstable.

Tempo hardforks.

```ts
type Tempo =
  | "genesis"
  | "T0"
  | "T1"
  | "T1A"
  | "T1B"
  | "T1C"
  | "T2"
  | "T3"
  | "T4"
  | "T5"
  | "T6"
  | "T7"
  | "T8"
  | "T9"
  | "T10"
  | "T11"
  | "T12"
  | "T13"
  | "T14"
  | "T15"
```
