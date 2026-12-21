# Configuring local chains

Give each chain a name that describes its role in your application. The name is local to the declaration. The
chain ID is what the wallet and client use when signing a transaction.

For a wallet that selects a network by ID, set the IDs explicitly and check them against the application's chain
configuration.

## Before you start

- Node 22.19 or later and devnet installed. See [Installation](../../01_devnet/01_installation/index.md).
- anvil 1.10.1 (`foundryup --install v1.10.1`). `devnet doctor` checks it: see
  [Check your machine](../../10_debugging/01_check-your-machine/index.md).

## Declare several chains

The following declaration combines an Ethereum parent with an OP Stack child. The Tempo chain is independent.
Only the parent relationship affects startup order.

```ts
// devnet.config.ts
import { defineDevnet, ethereum, opStack, tempo } from "devnet"

export default defineDevnet({
  chains: {
    l1: ethereum(),
    op: opStack({ parent: "l1" }),
    pay: tempo()
  }
})
```

Start it and read what each chain became:

```ts
// chains.ts
import { createDevnet } from "devnet"
import config from "./devnet.config.ts"

await using devnet = await createDevnet(config)

for (const chain of [devnet.l1, devnet.op, devnet.pay]) {
  console.log(chain.name, chain.family, chain.chainId, chain.hardfork)
}
```

```text
l1 ethereum 31337 ethereum:bpo2
op opStack 31338 optimism:karst
pay tempo 31339 tempo:t14
```

[`defineDevnet`](../../../reference/devnet.md#definedevnet) only describes the chains, and
[`createDevnet`](../../../reference/devnet.md#createdevnet) starts them all at once, each parent before its children.

Each chain name becomes a member of the handle (`devnet.op`), so a name must be an identifier. Names the handle
already uses, such as `stop`, `accounts` or `then`, are type errors.

An `opStack` or `base` chain's `parent` must be an `ethereum` chain of the same declaration. The parent's client
gets viem's OP Stack L1 actions, and the child's client gets the L2 actions.

See [Declarations and chains](../../01_devnet/04_declarations-and-chains/index.md) for how a declaration becomes running
chains.

## Pick a family

A chain's **family** decides what anvil emulates and which hardforks it accepts:

| Function     | Family     | anvil runs                         | `"mainnet"` hardfork | Seconds per block |
| ------------ | ---------- | ---------------------------------- | -------------------- | ----------------- |
| `ethereum()` | `ethereum` | its default network                | `bpo2`               | 12                |
| `opStack()`  | `opStack`  | `--network optimism`               | `karst`              | 2                 |
| `base()`     | `base`     | `--network base` (release builds)  | `denim`              | 2                 |
| `tempo()`    | `tempo`    | `--network tempo`                  | `T14`                | 1                 |
| `monad()`    | `monad`    | `--network monad` (release builds) | `MonadTen`           | 1                 |
| `celo()`     | `celo`     | `--celo`, on Ethereum hardforks    | `bpo2`               | 1                 |
| `custom()`   | `custom`   | the family it is based on          | that family's        | that family's     |

`opStack()` and `base()` take a `parent`. `tempo()` takes a `feeToken`: see [Use Tempo](../04_use-tempo/index.md). Real
chains such as Unichain or Linea come from presets: see [Use OP Stack and presets](../03_use-op-stack-and-presets/index.md).

anvil does not emulate every rule of every family. Each family lists what it misses as caveats, such as
`op/no-l1-fee` for OP Stack chains and `monad/full-gas-limit` for Monad, and devnet logs them at info level when
a chain of the family starts.

### Use a chain of your own

`custom()` runs a chain under the rules of another family and gives its client your viem chain as a template:

```ts
// devnet.custom.ts
import { custom, defineDevnet, ethereum } from "devnet"
import { Family } from "devnet/effect"
import { defineChain } from "viem"

const appchain = defineChain({
  id: 7_777,
  name: "Appchain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.appchain.example"] } }
})

export default defineDevnet({
  chains: {
    l1: ethereum(),
    app: custom({ chainId: 7_777, family: Family.custom({ chain: appchain, base: Family.opStack }) })
  }
})
```

The `app` chain runs on anvil's OP Stack network, with the hardforks of `opStack`. Its client has viem's
Ethereum actions only, and its `rpcUrls` point at the local anvil. Without `base`, the family is `ethereum`.

## Set chain ids

A chain without `chainId` gets its family's default, 31337, or the next free id in declaration order. That is
why the devnet in "Declare several chains" numbers its chains 31337, 31338 and 31339.

Set `chainId` when contracts or signatures depend on a real id:

```ts
// devnet.ids.ts
import { defineDevnet, ethereum, opStack } from "devnet"

export default defineDevnet({
  chains: {
    l1: ethereum({ chainId: 1 }),
    op: opStack({ parent: "l1", chainId: 10 })
  }
})
```

Explicit ids are taken first, and fresh chains skip them. Two chains with the same explicit id throw a
`DeclarationError` when the devnet is declared. A fork keeps its upstream chain's id: see [Fork a live chain](../02_fork-a-live-chain/index.md).

### Run a declaration on other chain ids

[`withChainIds`](../../../reference/devnet.md#withchainids) derives a declaration with the same chains and
modules, some on other ids. Use it when one suite needs real ids, such as an indexer that only serves chain 1:

```ts
// devnet.indexed.ts
import { defineDevnet, ethereum, withChainIds } from "devnet"
import { tokens } from "devnet/modules/tokens"

export const Local = defineDevnet({
  id: "local",
  chains: { l1: ethereum() },
  modules: [tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } })]
})

export const Indexed = withChainIds(Local, { l1: 1 }, { id: "indexed" })
```

The derived declaration has its own identifier, so it runs in its own Vitest slots and caches its setup modules'
layers apart from the original. Without `id`, the identifier is the original's with the new ids, such as
`local@l1-1`. The other chains keep their ids.

## Choose a hardfork

Every chain runs an explicit hardfork, because anvil's own default changes between releases. The default is
`"mainnet"`: the hardfork the family's main chain runs, from a table versioned with anvil 1.10.1.

```ts
// devnet.hardforks.ts
import { defineDevnet, ethereum, opStack } from "devnet"

export default defineDevnet({
  chains: {
    l1: ethereum({ hardfork: "pectra" }),
    op: opStack({ parent: "l1", hardfork: "isthmus" })
  }
})
```

- A hardfork is a name of the chain's family in any letter case, or an alias: `merge`, `shapella`, `dencun`, `pectra`,
  `fusaka` and `glamsterdam` for Ethereum. `chain.hardfork` reports the resolved flag, such as `ethereum:prague`.
- A hardfork of another family fails when the chain starts, with `InvalidConfig` listing the valid names.
- `"latest"` is always rejected. Use `"mainnet"` instead.
- Hardforks not yet live on mainnet are allowed: `bpo3` to `bpo5` and `amsterdam` on Ethereum, `lagoon` on OP Stack,
  `everest` and `zenith` on Base, `T15` on Tempo, `MonadNext` on Monad.

A wrong family's hardfork:

```ts
// wrong-hardfork.ts
import { createDevnet, defineDevnet, ethereum, isDevnetError, opStack } from "devnet"

try {
  await createDevnet(defineDevnet({ chains: { l1: ethereum(), op: opStack({ parent: "l1", hardfork: "prague" }) } }))
} catch (error) {
  if (isDevnetError(error)) console.error(error.reason._tag, error.message)
}
```

```text
InvalidConfig hardfork: "prague" is not a optimism hardfork in anvil 1.10; use one of bedrock, regolith, canyon, ecotone, fjord, granite, holocene, isthmus, jovian, karst, lagoon, or "mainnet"
```

The hardfork of `ethereum()`, `opStack()` and the other functions is typed as a string, so this mistake is
caught at startup, not by the type checker. A preset's `hardfork` is typed per family.

## Pass anvil options

`anvil` takes every flag of anvil 1.10.1, typed and grouped by what it controls:

```ts
// devnet.anvil.ts
import { defineDevnet, ethereum, Millis, opStack, Seconds, Wei } from "devnet"

export default defineDevnet({
  chains: {
    l1: ethereum({
      anvil: {
        mining: { mode: "interval", blockTime: Seconds(2) },
        evm: { gasLimit: 60_000_000n, baseFee: Wei(1_000_000_000n) }
      }
    }),
    op: opStack({
      parent: "l1",
      anvil: {
        mining: { mode: "coalesce", window: Millis(50) },
        logging: { printTraces: true }
      }
    })
  }
})
```

Values carry their unit as a brand: `Seconds`, `Millis`, `Ether` and `Wei`, all exported from `devnet`.

| Group      | Options                                                                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `server`   | `port`, `host`, `cors`, `noRequestSizeLimit`, `ipc`, `cachePath`, `configOut`, `threads`, `profile`                                                                            |
| `accounts` | `count`, `balance`, `mnemonic` (`phrase`, `random` or `seed`), `derivationPath`, `fund`, `autoImpersonate`                                                                     |
| `chain`    | `id`, `hardfork`, `genesis`, `genesisTimestamp`, `genesisNumber`, `slotsInAnEpoch`                                                                                             |
| `mining`   | `mode` (`coalesce`, `auto`, `manual` or `interval`), `window`, `blockTime`, `mixed`, `order`, `maxTransactions`                                                                |
| `state`    | `path`, or `load` and `dump`; `interval`, `preserveHistorical`, `pruneHistory` or `maxPersistedStates`, `transactionBlockKeeper`                                               |
| `evm`      | `gasLimit`, `txGasLimit`, `gasPrice`, `baseFee`, `disableMinPriorityFee`, `codeSizeLimit`, `memoryLimit`, `stepsTracing`, `disableCreate2Deployer`, `disablePoolBalanceChecks` |
| `tempo`    | `feePayer`, `epochLength`, `consensusSeed` (Tempo chains only)                                                                                                                 |
| `base`     | `activationAdmin` (Base chains only)                                                                                                                                           |
| `logging`  | `verbosity`, `quiet`, `format`, `color`, `printTraces`, `disableConsoleLog`                                                                                                    |
| other      | `extraArgs` (more command-line arguments), `env` (anvil's environment, such as `RUST_LOG`)                                                                                     |

The [`AnvilOptions`](../../../reference/effect/AnvilOptions.md#anviloptions) reference maps each option to its
flag. Fork options are set through the chain's `source`, not `anvil.fork`.

### Know devnet's defaults

devnet starts anvil with these defaults so runs are deterministic. Each one can be overridden:

- `server`: port 0 (anvil picks a free port, which devnet reads back), host `127.0.0.1`, one thread, no request-size
  limit.
- `mining`: `coalesce`, that is automine with a 20 ms window, so transactions sent together usually share a block.
  Under heavy load a burst can span two blocks. A test that checks exact block contents uses `{ mode: "manual" }`.
- `chain`: genesis at 2026-01-01T00:00:00Z, then a fixed number of seconds per block (the table in "Pick a family").
  `timestampInterval` on the chain changes it. See [Move chain time](../07_move-chain-time/index.md).
  `slotsInAnEpoch` is 0, so the `safe` and `finalized` tags name the latest block. anvil's own 32 puts them 32 and 64
  blocks back, which a chain loaded from a state no longer holds: the tags return `null` and indexers waiting for
  them stall. Set `anvil: { chain: { slotsInAnEpoch: 32 } }` for anvil's depth.
- `evm`: a base fee of zero on every family except Tempo.
- `logging`: no colour.

Your options are merged over the defaults field by field. `mining` is one choice and replaces the default whole.

### Simulate L2 fees

anvil adds a 1 gwei minimum tip to every gas price. To size gas budgets as you would on an L2 such as Base, set a low
base fee and drop the minimum tip:

```ts
// devnet.l2-fees.ts
import { defineDevnet, ethereum, Wei } from "devnet"

export default defineDevnet({
  chains: {
    l1: ethereum({ anvil: { evm: { baseFee: Wei(1_000_000n), disableMinPriorityFee: true } } })
  }
})
```

The base fee then moves with each block, as EIP-1559 sets it. Transactions that devnet sends without fees, and the
operations sent through `bundler.client()` on the dev bundler, pay these fees, not anvil's 1 gwei tip.

### Know what is refused

Combinations anvil rejects either do not type-check or fail before anvil starts, with `InvalidConfig` naming the
option:

- Two mnemonic sources, a fork block and a fork transaction, or `state.path` with `state.load` are type errors.
- `anvil.network`, `anvil.chain.id` or `anvil.chain.hardfork` that contradict the chain's declaration are refused.
  Set `chainId` and `hardfork` on the chain instead.
- `anvil.fork` is refused: use `source: fork(...)`.
- An `extraArgs` flag that devnet already emits is refused in every spelling (`--port`, `-p0`, `--port=1`), because
  anvil rejects repeated flags. A flag anvil does not know fails with `Unsupported`.
- `logging.quiet` and `logging.format` need a fixed `server.port`, since they hide the line devnet reads the port
  from.

## Set dev accounts

Every chain has anvil's dev accounts: 10 accounts with 10,000 ether each, from anvil's default mnemonic. These
keys are public: never use them on a real network.

Set the accounts of every chain at the devnet level, or of one chain under `anvil.accounts`:

```ts
// devnet.accounts.ts
import { defineDevnet, Ether, ethereum, opStack } from "devnet"

export default defineDevnet({
  accounts: { count: 3, balance: Ether(1_000n) },
  chains: {
    l1: ethereum(),
    op: opStack({
      parent: "l1",
      anvil: { accounts: { count: 5, fund: { "0x28C6c06298d514Db089934071355E5743bf21d60": Ether(50n) } } }
    })
  }
})
```

The devnet-level `accounts` takes `count`, `balance` and `mnemonic`. A chain's own `anvil.accounts` replaces it
whole, so `op` gets 5 accounts at anvil's default balance. `chain.accounts` holds the accounts as viem accounts,
and the client signs with the first.

## Declare with the builder

The Effect API declares the same devnet with a builder. `Devnet.make(id).add(...)` and `defineDevnet` give equal
values:

```ts
// devnet.builder.ts
import { Chain, Devnet } from "devnet/effect"

export class Local extends Devnet.make("local")
  .add({ l1: Chain.ethereum() })
  .add({ op: Chain.opStack({ parent: "l1" }) })
{}

const Record = Devnet.define({ id: "local", chains: { l1: Chain.ethereum(), op: Chain.opStack({ parent: "l1" }) } })

Devnet.fingerprint(Local) === Devnet.fingerprint(Record) // => true
```

- `add` can be called several times, and `enable(...)` adds modules. Each step checks names and parents as
  `defineDevnet` does.
- Extending the result as a class gives the declaration a named type.
- `createDevnet(Local)` starts a builder declaration too. With Effect, `Devnet.layer(Local)` starts it.
- `Devnet.make(id, { accounts, anvil: { binary } })` takes the devnet-level options. `anvil.binary` runs a specific
  anvil instead of the one devnet finds.

## Configuration options

The options every chain function takes:

| Option              | Default                              | What it sets                                              |
| ------------------- | ------------------------------------ | --------------------------------------------------------- |
| `chainId`           | the family's 31337, or the next free | The chain id                                              |
| `hardfork`          | `"mainnet"`                          | A hardfork of the family, or an alias                     |
| `source`            | `empty()`                            | Where state starts: `empty`, `genesis`, `state` or `fork` |
| `anvil`             | devnet's defaults                    | anvil's options, grouped                                  |
| `timestampInterval` | the family's seconds per block       | Seconds between block timestamps, or `"wall-clock"`       |
| `backend`           | a local anvil process                | Where the chain runs, such as a container                 |
| `viemContracts`     | none                                 | Contracts the genesis holds, added to the viem chain      |
| `parent`            | none (`opStack`, `base` only)        | The Ethereum chain it settles on                          |
| `l1Contracts`       | none (`opStack`, `base` only)        | Its contracts on the parent, for viem's L1 and L2 actions |

Sources are covered in [Fork a live chain](../02_fork-a-live-chain/index.md) and [Save and load chain state](../05_save-and-load-chain-state/index.md). Backends are covered in [Run chains and services in Docker](../../09_running/02_run-chains-and-services-in-docker/index.md). The [`Chain`](../../../reference/effect/Chain.md)
reference lists every declaration function.

## Common errors

### `DeclarationError` when the devnet is declared

A chain name is reserved or not an identifier, a `parent` is missing or not an `ethereum` chain, or two chains
share an explicit chain id. The message names the chain. A static declaration gets the same text as a type
error.

### `InvalidConfig` at startup

A hardfork is not one of the family's, or an anvil option breaks a rule. `error.reason.path` names the option,
such as `anvil.extraArgs` or `hardfork`.

### `FamilyUnavailable`

The anvil binary has no network for the family. Base and Monad exist only in release builds of anvil: install
one with `foundryup --install v1.10.1`.

### `Unsupported` naming a flag

An `extraArgs` flag is not one anvil 1.10.1 knows. Check the spelling against `anvil --help`.

## Related guides

- [Fork a live chain](../02_fork-a-live-chain/index.md)
- [Use OP Stack and presets](../03_use-op-stack-and-presets/index.md)
- [Move chain time](../07_move-chain-time/index.md)
- [Test with Vitest](../../02_testing/02_test-with-vitest/index.md)
