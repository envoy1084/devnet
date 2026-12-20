# devnet/effect/Anvil

Starting anvil from a chain's description.

`Anvil.Config` describes one chain: its family, hardfork, chain id, source and `AnvilOptions`. `toArgs` turns it
into exactly one command line, deterministic and in a fixed flag order, with devnet's defaults for flake-free
tests: a port anvil picks itself, one thread, an explicit hardfork, a pinned genesis time, transactions grouped
into one block, a zero base fee and no colour. Values the user sets win over the source's, which win over the
family's, which win over devnet's; a contradiction is an error naming both.

```ts
import { Anvil } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constants](#constants) · [Constructors](#constructors) · [Guards](#guards) · [Models](#models) · [References](#references)

## Constants

### defaults

Since 0.0.1. Stability: unstable.

devnet's defaults for every anvil it starts, beyond those of the chain's family.

```ts
declare const defaults: {
  readonly genesisTimestamp: bigint
  readonly coalescingWindow: Millis
  readonly slotsInAnEpoch: number
  readonly threads: number
  readonly host: string
}
```

**Members**

- `genesisTimestamp`: The genesis time of fresh chains: 2026-01-01T00:00:00Z.
- `coalescingWindow`: How long automine waits to group transactions into one block.
- `slotsInAnEpoch`: `chain.slotsInAnEpoch`: 0, so `safe` and `finalized` name the latest block, which a loaded state still has
  (anvil's own 32 puts them 32 and 64 blocks back).

## Constructors

### probe

Since 0.0.1. Stability: unstable.

Reads what a binary supports from its `--markdown-help`, once per binary identity.

**Details**

A version other than the one devnet's flag table was written for logs a warning once; its hidden flags are then
treated as absent.

```ts
declare function probe(binary: Binary.Resolved): Effect.Effect<Capabilities, DevnetError.DevnetError, Binary.Binary>
```

### start

Since 0.0.1. Stability: unstable.

Starts anvil for a chain and waits until it runs what was asked for.

**Details**

- Resolves and probes the binary, prepares the instance directory and starts anvil through the `Backend`.
- Waits up to `StartupTimeout` (`ForkStartupTimeout` for forks) for the listening line and `eth_chainId`.
- Sets the block timestamp interval, checks `anvil_nodeInfo` against the hardfork, network and chain id, and
  reads the dev accounts.
- A fork upstream that cannot be reached fails with `ForkUnavailable` naming only its host.

```ts
declare function start(
  config: Config,
  options?: { readonly binary?: string | undefined }
): Effect.Effect<
  Instance,
  DevnetError.DevnetError,
  Backend.Backend | Binary.Binary | FileSystem.FileSystem | Path.Path | HttpClient.HttpClient | Scope.Scope
>
```

**Example** (A fresh OP Stack chain)

```ts
import { Anvil, Family, Source } from "devnet/effect"
import { Effect } from "effect"

const program = Effect.gen(function*() {
  const anvil = yield* Anvil.start({
    chain: "op",
    family: Family.opStack,
    hardfork: "mainnet",
    chainId: 901,
    source: Source.empty(),
    options: {},
    timestampInterval: 2,
    directory: "/tmp/devnet/op"
  })
  return anvil.rpcUrl
})
```

### toArgs

Since 0.0.1. Stability: unstable.

Builds anvil's command line for a chain.

**Details**

The flags come out in the order of devnet's flag table, so equal configs give equal command lines. Every flag is
checked against the binary's capabilities, so a flag a build lacks (such as `--network base` in a source build)
fails with `Unsupported` or `FamilyUnavailable` instead of an anvil error. `extraArgs` are appended; one that
sets a flag devnet already emits, in any spelling, fails with `InvalidConfig`.

**Gotchas**

anvil has no environment form for fork URLs and headers, so they are on its command line, which other users of
the machine can read with `ps`.

```ts
declare function toArgs(config: Config, capabilities: Capabilities): Result.Result<Args, DevnetError.DevnetError>
```

### toSpec

Since 0.0.1. Stability: unstable.

Prepares a chain's instance directory (genesis files, decompressed states) and returns the backend spec that
starts its anvil.

```ts
declare function toSpec(
  config: Config,
  capabilities: Capabilities
): Effect.Effect<
  { readonly spec: Backend.Spec; readonly args: Args },
  DevnetError.DevnetError,
  FileSystem.FileSystem | Path.Path
>
```

## Guards

### isInstance

Since 0.0.1. Stability: unstable.

Checks whether a value is an `Instance`.

```ts
declare function isInstance(u: unknown): u is Instance
```

## Models

### Args

Since 0.0.1. Stability: unstable.

anvil's command line for a chain, with what must happen before the start.

```ts
interface Args {
  readonly args: ReadonlyArray<string | Redacted.Redacted<string>>
  readonly env: Readonly<Record<string, string | Redacted.Redacted<string>>>
  readonly redaction: Redaction.Redaction
  readonly files: ReadonlyArray<{ readonly path: string; readonly contents: string }>
  readonly decompress: ReadonlyArray<{ readonly from: string; readonly to: string }>
  readonly port: { readonly _tag: "Discover" } | { readonly _tag: "Fixed"; readonly port: number }
  readonly hardfork: Hardfork.Resolved
}
```

**Members**

- `args`: The arguments, with fork URLs, headers and mnemonics kept `Redacted` in devnet's logs, errors and pid files. A local
  anvil forks through a loopback proxy (`Anvil.start`), so an upstream's URL and headers never reach its command line.
- `redaction`: The secrets to keep out of anvil's logs.
- `files`: Files to write before the start, such as a genesis given as an object.
- `decompress`: `.json.gz` states to decompress before the start; anvil reads plain JSON only.

### Capabilities

Since 0.0.1. Stability: unstable.

What one anvil binary supports, read from its `--markdown-help`.

```ts
interface Capabilities {
  readonly binary: Binary.Resolved
  readonly version: string
  readonly tested: boolean
  readonly flags: ReadonlySet<string>
  readonly networks: ReadonlySet<"ethereum" | "optimism" | "base" | "tempo" | "monad">
  readonly celo: boolean
  readonly table: Hardfork.Table
}
```

**Members**

- `version`: The version, such as `"1.10.1"`.
- `tested`: Whether this is the version devnet's flag table was written for.
- `flags`: The flags it accepts: its visible flags, and the table's hidden ones when it is the tested version.
- `networks`: The networks `--network` accepts; release builds have all five.

### Config

Since 0.0.1. Stability: unstable.

One chain to start with anvil.

```ts
interface Config {
  readonly chain: string
  readonly family: Family.Family.Any
  readonly hardfork: string
  readonly chainId: number | undefined
  readonly source: Source.Source
  readonly options: AnvilOptions
  readonly timestampInterval: number | "wall-clock"
  readonly directory: string
  readonly caveats?: ReadonlyArray<Family.Caveat> | undefined
  readonly backend?: Backend.Ref | undefined
}
```

**Members**

- `chain`: The chain's name, for logs and errors.
- `hardfork`: A hardfork of the family, an alias, or `"mainnet"`.
- `chainId`: `undefined` only for forks, which keep the upstream chain's id.
- `timestampInterval`: Seconds between block timestamps, or `"wall-clock"` to follow real time.
- `directory`: An empty directory for this instance: anvil's working directory, its accounts file, decompressed states.
- `caveats`: What anvil does not emulate for this chain: the family's by default, with a preset's own added.
- `backend`: The backend that runs anvil, such as a container; the default one when none.

### Instance

Since 0.0.1. Stability: unstable.

A running anvil, valid until the scope that started it closes.

```ts
interface Instance extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [InstanceTypeId]: typeof InstanceTypeId
  readonly chain: string
  readonly family: Family.Family.Any
  readonly hardfork: Hardfork.Resolved
  readonly chainId: number
  readonly rpcUrl: string
  readonly wsUrl: string
  readonly port: number
  readonly accounts: ReadonlyArray<{ readonly address: Address; readonly privateKey: Redacted.Redacted<Hex> }>
  readonly nodeInfo: NodeInfo
  readonly capabilities: Capabilities
  readonly node: Backend.NodeHandle
  readonly argv: ReadonlyArray<string>
  readonly caveats: ReadonlyArray<Family.Caveat>
}
```

**Members**

- `accounts`: The dev accounts and their keys, from anvil's accounts file.
- `argv`: The command line with secrets redacted, for manifests and errors.

### NodeInfo

Since 0.0.1. Stability: unstable.

What `anvil_nodeInfo` reports about a running node.

```ts
interface NodeInfo {
  readonly hardFork: string
  readonly network: string
  readonly chainId: number
  readonly baseFee: bigint
  readonly gasLimit: bigint
  readonly forkUrlHost: string | undefined
  readonly forkBlockNumber: bigint | undefined
}
```

**Members**

- `hardFork`: As anvil prints it, such as `"Bpo2"` or `"Karst"`.

## References

### ForkStartupTimeout

Since 0.0.1. Stability: unstable.

How long `start` waits for a forking anvil, which first reads the upstream chain, to become ready.

```ts
declare const ForkStartupTimeout: Context.Reference<Duration.Input>
```

### StartupTimeout

Since 0.0.1. Stability: unstable.

How long `start` waits for a fresh anvil to become ready.

```ts
declare const StartupTimeout: Context.Reference<Duration.Input>
```
