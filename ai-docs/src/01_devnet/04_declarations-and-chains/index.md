# Declarations and chains

Use `defineDevnet` to describe the chains your application uses. The keys you give the chains become properties
on the running devnet and fixtures in your tests.

Export the declaration from a module of its own. Importing the module should be enough to inspect the
configuration without starting any processes.

```ts
// devnet.config.ts
import { defineDevnet, ethereum, opStack } from "devnet"

export default defineDevnet({
  chains: {
    l1: ethereum(),
    op: opStack({ parent: "l1" })
  }
})
```

```mermaid
flowchart LR
  D[Declaration] --> C[Chains]
  C --> F[Family and hardfork]
  C --> S[Source]
  D --> M[Modules]
```

## Chains and names

A **chain** is one local node, declared under a name. The name becomes a member of the handle (`devnet.op`), so it
must be an identifier: letters, digits and `_`, not starting with a digit.

Names the devnet handle already uses are reserved: `accounts`, `chains`, `clock`, `snapshot`, `revert`, `reset`,
`stop`, `then` and the others in [`Devnet.reservedNames`](../../../reference/effect/Devnet.md#reservednames). A reserved
name is a type error. A declaration built at run time throws `DeclarationError` with the same message:

```text
devnet: chain name "stop" is reserved by the devnet handle; rename the chain
```

Under Vitest, a chain named like a test context key (`task`, `expect`) is a type error too.

## Families

A chain's **family** decides how anvil emulates it: its network, its hardforks, its viem chain and its default time
between blocks.

| Family     | Declared with | anvil network     | `"mainnet"` hardfork | Seconds per block |
| ---------- | ------------- | ----------------- | -------------------- | ----------------- |
| `ethereum` | `ethereum()`  | default           | `bpo2`               | 12                |
| `opStack`  | `opStack()`   | `optimism`        | `karst`              | 2                 |
| `base`     | `base()`      | `base`            | `denim`              | 2                 |
| `tempo`    | `tempo()`     | `tempo`           | `T14`                | 1                 |
| `monad`    | `monad()`     | `monad`           | `MonadTen`           | 1                 |
| `celo`     | `celo()`      | `--celo`          | `bpo2`               | 1                 |
| `custom`   | `custom()`    | its base family's | its base family's    | its base family's |

`base` and `monad` need a release build of anvil: a source build lacks those networks and fails with
`FamilyUnavailable`. An `opStack` or `base` chain may name a `parent`, which must be an `ethereum` chain of the
same
devnet.

## Hardforks

`hardfork` defaults to `"mainnet"`: the hardfork the family's main network runs, from a table versioned with anvil
1.10.1. Pin a name to keep a chain on one hardfork when the table moves: `ethereum({ hardfork: "prague" })`. Common
aliases work (`pectra`, `fusaka`). devnet always passes an explicit hardfork to anvil, because anvil's own default
changes between releases.

A hardfork the family does not have fails at start with `InvalidConfig` and lists the valid names. `"latest"` is
refused: use `"mainnet"`.

## Presets

A **preset** declares a real chain: its chain id, its viem chain and the hardfork its mainnet runs.

```ts
// presets.ts
import { defineDevnet, ethereum, preset, presets } from "devnet"

export default defineDevnet({
  chains: {
    l1: ethereum(),
    unichain: preset(presets.unichain, { parent: "l1" })
  }
})
```

A preset's `hardfork` option is typed to its family. A preset of an EVM-equivalent chain (Linea, Scroll, BNB,
Polygon,
Avalanche) runs Ethereum rules: its own precompiles and system contracts are not emulated, and devnet logs each
such
caveat once when the chain starts. `arbitrum` can only be forked. See
[Use OP Stack chains and presets](../../03_chains/03_use-op-stack-and-presets/index.md).

## Sources

A **source** says where a chain's state starts. Each is a function exported by `devnet`:

| Source                  | Starts from                                                                  |
| ----------------------- | ---------------------------------------------------------------------------- |
| `empty()` (the default) | anvil's genesis at 2026-01-01T00:00:00Z, with the dev accounts funded        |
| `genesis({ path })`     | a genesis file, or `genesis({ json })` for an object devnet writes to a file |
| `state(path)`           | a saved state file; `.json.gz` files are decompressed first                  |
| `fork({ url })`         | a live chain, at `blockNumber` when you pin one; `state` loads a dump on top |

Fork URLs and header values stay redacted in devnet's logs and errors, which show the host only. A fork without a
pinned `blockNumber` follows its upstream, so setup modules never cache it. See
[Fork a live chain](../../03_chains/02_fork-a-live-chain/index.md) and
[Save and load chain state](../../03_chains/05_save-and-load-chain-state/index.md).

> [!CAUTION]
> **A fork URL usually holds an API key.** devnet redacts it everywhere it writes, and a local anvil reaches the
> upstream through a loopback proxy, so the URL and headers stay off its command line. Read the URL from the
> environment (`process.env.ETH_RPC`) and never commit it.

## Chain ids

A chain without `chainId` gets its family's default, 31337, or the next free id when another chain of the devnet
already has it. In the declaration at the top of this page, `l1` is 31337 and `op` is 31338. A fork keeps its
upstream's chain id. Two chains with the same explicit `chainId` throw `DeclarationError` when the devnet is
declared.

## Devnet options

Besides `chains` and `modules`, a declaration takes:

- `id`: the devnet's name, `"devnet"` by default. It seeds the keys `accounts.derive` gives.
- `anvil.binary`: a path to the anvil to run, instead of the one devnet finds.
- `accounts`: `count`, `mnemonic` and `balance` of the dev accounts on every chain that does not set its own.

The Effect API declares the same value with `Devnet.make("local").add({ l1: Chain.ethereum() })` or
`Devnet.define`.
See [Effect and Promise APIs](../05_effect-and-promise-apis/index.md).

## Related guides

- [Declare chains](../../03_chains/01_declare-chains/index.md): anvil options, mining modes and more chains.
- [Modules](../../08_modules/01_modules/index.md): what `modules` adds to a declaration.
- [How devnet works](../03_how-devnet-works/index.md): what happens when a declaration starts.
