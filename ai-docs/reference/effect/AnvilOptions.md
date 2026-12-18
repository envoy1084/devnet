# devnet/effect/AnvilOptions

Typed options for every flag of anvil 1.10.1.

The 80 options of anvil are grouped (`server`, `accounts`, `chain`, `mining`, `fork`, `state`, `evm`, `network`,
`tempo`, `base`, `logging`), use the units of `Units`, and model mutually exclusive flags as unions, so a
combination anvil would reject does not type-check. `validate` checks what types cannot express and reports it as
`InvalidConfig` naming the field, so an anvil argument error never reaches the user. `extraArgs` and `env` pass
anything else through.

```ts
import { AnvilOptions } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Models](#models) · [Validation](#validation)

## Models

### AccountsOptions

Since 0.0.1. Stability: unstable.

Dev accounts.

```ts
interface AccountsOptions {
  readonly count?: number | undefined
  readonly balance?: Ether | undefined
  readonly mnemonic?: Mnemonic | undefined
  readonly derivationPath?: string | undefined
  readonly fund?: Readonly<Record<Address, Ether>> | undefined
  readonly autoImpersonate?: boolean | undefined
}
```

**Members**

- `count`: `--accounts`.
- `balance`: `--balance`: whole ether per account.
- `mnemonic`: `--mnemonic`, `--mnemonic-random` or `--mnemonic-seed-unsafe`.
- `derivationPath`: `--derivation-path`: the prefix; the account index is appended.
- `fund`: `--fund-accounts`: extra addresses funded at genesis, in whole ether.
- `autoImpersonate`: `--auto-impersonate`: every sender is unlocked.

### AnvilOptions

Since 0.0.1. Stability: unstable.

Every option of anvil 1.10.1, grouped.

```ts
interface AnvilOptions {
  readonly server?: ServerOptions | undefined
  readonly accounts?: AccountsOptions | undefined
  readonly chain?: ChainOptions | undefined
  readonly mining?: Mining | undefined
  readonly fork?: ForkOptions | undefined
  readonly state?: StateOptions | undefined
  readonly evm?: EvmOptions | undefined
  readonly network?: Network | undefined
  readonly tempo?: TempoOptions | undefined
  readonly base?: BaseOptions | undefined
  readonly logging?: LoggingOptions | undefined
  readonly extraArgs?: ReadonlyArray<string> | undefined
  readonly env?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
}
```

**Members**

- `network`: Normally set by the chain's family, which it must agree with.
- `extraArgs`: Appended after the generated flags. A flag devnet already emits, in any spelling, is rejected.
- `env`: Added to anvil's environment, such as `RUST_LOG`. `ANVIL_IP_ADDR` is rejected: use `server.host`.

### BaseOptions

Since 0.0.1. Stability: unstable.

Base network options; valid on Base with a release build of anvil only.

```ts
interface BaseOptions {
  readonly activationAdmin?: Address | undefined
}
```

**Members**

- `activationAdmin`: `--base-activation-admin`.

### ChainOptions

Since 0.0.1. Stability: unstable.

Chain identity and genesis.

```ts
interface ChainOptions {
  readonly id?: number | undefined
  readonly hardfork?: string | undefined
  readonly genesis?: string | undefined
  readonly genesisTimestamp?: bigint | undefined
  readonly genesisNumber?: bigint | undefined
  readonly slotsInAnEpoch?: number | undefined
}
```

**Members**

- `id`: `--chain-id`.
- `hardfork`: `--hardfork`, as `namespace:name`; `latest` is never valid.
- `genesis`: `--init`: a genesis file, which must exist.
- `genesisTimestamp`: `--timestamp`: the genesis timestamp in seconds.
- `genesisNumber`: `--number`: the genesis block number.
- `slotsInAnEpoch`: `--slots-in-an-epoch`: depth of the `safe` and `finalized` tags.

### EvmOptions

Since 0.0.1. Stability: unstable.

Gas, fees and execution limits.

```ts
interface EvmOptions {
  readonly gasLimit?: bigint | "disabled" | undefined
  readonly txGasLimit?: boolean | undefined
  readonly gasPrice?: Wei | undefined
  readonly baseFee?: Wei | undefined
  readonly disableMinPriorityFee?: boolean | undefined
  readonly codeSizeLimit?: number | "disabled" | undefined
  readonly memoryLimit?: bigint | undefined
  readonly stepsTracing?: boolean | undefined
  readonly disableCreate2Deployer?: boolean | undefined
  readonly disablePoolBalanceChecks?: boolean | undefined
}
```

**Members**

- `gasLimit`: `--gas-limit`, or `--disable-block-gas-limit` for `"disabled"`.
- `txGasLimit`: `--enable-tx-gas-limit`: the EIP-7825 transaction cap.
- `gasPrice`: `--gas-price`.
- `baseFee`: `--block-base-fee-per-gas`.
- `disableMinPriorityFee`: `--disable-min-priority-fee`.
- `codeSizeLimit`: `--code-size-limit` in bytes, or `--disable-code-size-limit` for `"disabled"`.
- `memoryLimit`: `--memory-limit`: bytes per execution.
- `stepsTracing`: `--steps-tracing`.
- `disableCreate2Deployer`: `--disable-default-create2-deployer`.
- `disablePoolBalanceChecks`: `--disable-pool-balance-checks`.

### FieldPath

Since 0.0.1. Stability: unstable.

The path of an option within `AnvilOptions`, as the flag table names it.

```ts
type FieldPath =
  | `server.${keyof ServerOptions & string}`
  | `accounts.${keyof AccountsOptions & string}`
  | `chain.${keyof ChainOptions & string}`
  | "mining.mode"
  | "mining.window"
  | "mining.blockTime"
  | "mining.mixed"
  | `mining.${keyof MiningCommon & string}`
  | "fork.blockNumber"
  | "fork.chainId"
  | "fork.transactionHash"
  | `fork.${keyof ForkCommon & string}`
  | "state.path"
  | "state.load"
  | "state.dump"
  | "state.pruneHistory"
  | "state.maxPersistedStates"
  | `state.${keyof StateCommon & string}`
  | `evm.${keyof EvmOptions & string}`
  | "network"
  | `tempo.${keyof TempoOptions & string}`
  | `base.${keyof BaseOptions & string}`
  | `logging.${keyof LoggingOptions & string}`
```

### ForkOptions

Since 0.0.1. Stability: unstable.

Forking a live chain: at a block (negative counts back from the latest), after a transaction, or at the latest
block. `chainId` skips asking the upstream and needs a block number.

```ts
type ForkOptions =
  | ForkCommon & {
    readonly blockNumber?: bigint | undefined
    readonly chainId?: undefined
    readonly transactionHash?: undefined
  }
  | ForkCommon & {
    readonly blockNumber: bigint
    readonly chainId: number
    readonly transactionHash?: undefined
  }
  | ForkCommon & {
    readonly transactionHash: Hex
    readonly blockNumber?: undefined
    readonly chainId?: undefined
  }
```

**Members**

- `blockNumber`: `--fork-block-number`.
- `chainId`: `--fork-chain-id`: offline start from the local cache.
- `transactionHash`: `--fork-transaction-hash`.

### LoggingOptions

Since 0.0.1. Stability: unstable.

anvil's own log output.

```ts
interface LoggingOptions {
  readonly verbosity?: 0 | 1 | 2 | 3 | 4 | 5 | undefined
  readonly quiet?: boolean | undefined
  readonly format?: "json" | "markdown" | undefined
  readonly color?: "auto" | "always" | "never" | undefined
  readonly printTraces?: boolean | undefined
  readonly disableConsoleLog?: boolean | undefined
}
```

**Members**

- `verbosity`: `-v` repeated.
- `quiet`: `--quiet`: hides the line devnet reads the port from, so it needs a fixed port.
- `format`: `--json` or `--md`; `--json` takes no `color` and no `quiet`.
- `color`: `--color`.
- `printTraces`: `--print-traces`.
- `disableConsoleLog`: `--disable-console-log`.

### Mining

Since 0.0.1. Stability: unstable.

How blocks are mined. `coalesce` (automine that groups transactions arriving within `window`) is devnet's
default; `auto` mines one block per transaction, `manual` only on request, `interval` on a timer.

**Gotchas**

Coalescing is best-effort: a burst sent at once usually lands in one block, but under heavy load it can span two.
A test that asserts exact block contents uses `manual` and mines when it is ready.

```ts
type Mining =
  | MiningCommon & {
    readonly mode?: "coalesce" | undefined
    readonly window?: Millis | undefined
    readonly blockTime?: undefined
    readonly mixed?: undefined
  }
  | MiningCommon & {
    readonly mode: "auto" | "manual"
    readonly window?: undefined
    readonly blockTime?: undefined
    readonly mixed?: undefined
  }
  | MiningCommon & {
    readonly mode: "interval"
    readonly blockTime: Seconds
    readonly mixed?: boolean | undefined
    readonly window?: undefined
  }
```

**Members**

- `window`: `--transaction-coalescing-window`.
- `blockTime`: `--block-time`.
- `mixed`: `--mixed-mining`: also mine on every transaction.

### Mnemonic

Since 0.0.1. Stability: unstable.

Where dev account keys come from: a phrase, a random phrase of a given length, or a seed.

```ts
type Mnemonic =
  | { readonly phrase: string | Redacted.Redacted<string> }
  | { readonly random: true | 12 | 15 | 18 | 21 | 24 }
  | { readonly seed: bigint }
```

### Network

Since 0.0.1. Stability: unstable.

The execution family anvil emulates: `--network <family>`, or `--celo`.

```ts
type Network = "ethereum" | "optimism" | "base" | "tempo" | "monad" | "celo"
```

### ServerOptions

Since 0.0.1. Stability: unstable.

The HTTP and IPC server, threads and the Foundry profile.

```ts
interface ServerOptions {
  readonly port?: number | undefined
  readonly host?: string | NonEmptyReadonlyArray<string> | undefined
  readonly cors?: { readonly allowOrigin: string } | "disabled" | undefined
  readonly noRequestSizeLimit?: boolean | undefined
  readonly ipc?: boolean | string | undefined
  readonly cachePath?: string | undefined
  readonly configOut?: string | undefined
  readonly threads?: number | undefined
  readonly profile?: string | undefined
}
```

**Members**

- `port`: `--port`: `0` binds a free port, which devnet reads back.
- `host`: `--host`: one or more addresses. Never set through `env.ANVIL_IP_ADDR`.
- `cors`: `--allow-origin <origin>`, or `--no-cors` for `"disabled"`.
- `noRequestSizeLimit`: `--no-request-size-limit`: lifts the 2 MB request limit.
- `ipc`: `--ipc`: `true` serves on the default path.
- `cachePath`: `--cache-path`: the directory of persisted states.
- `configOut`: `--config-out`: a JSON file with the dev accounts and their keys.
- `threads`: `--threads`: `0` uses every core.
- `profile`: `--profile`: the `foundry.toml` profile that resolves fork URL aliases.

### StateOptions

Since 0.0.1. Stability: unstable.

Loading, dumping and keeping chain state.

```ts
type StateOptions = StateCommon & StateFiles & StateHistory
```

### TempoOptions

Since 0.0.1. Stability: unstable.

Tempo network options; valid on Tempo only.

```ts
interface TempoOptions {
  readonly feePayer?: Address | { readonly account: number } | undefined
  readonly epochLength?: number | undefined
  readonly consensusSeed?: Hex | Redacted.Redacted<Hex> | undefined
}
```

**Members**

- `feePayer`: `--tempo.fee-payer`: a dev account, by address or by index (`{ account: 3 }`); anvil co-signs sponsored
  transactions with its key. The last dev account by default.
- `epochLength`: `--tempo.epoch-length`: blocks per consensus epoch, not zero.
- `consensusSeed`: `--tempo.consensus-seed`: 32 bytes of hex.

## Validation

### validate

Since 0.0.1. Stability: unstable.

Checks the constraints of options that types cannot express, such as whole-second intervals, values anvil
stores in 64 bits, and flags that only work on one network or need another flag.

**Details**

The first problem found fails with `InvalidConfig`, whose `path` names the option (`anvil.state.interval`). The
flags devnet generates and `extraArgs` are checked when the command line is built.

```ts
declare function validate(options: AnvilOptions): Result.Result<AnvilOptions, DevnetError.DevnetError>
```

**Example** (Rejecting a fractional dump interval)

```ts
import { AnvilOptions, Units } from "devnet/effect"
import { Result } from "effect"

const result = AnvilOptions.validate({ state: { path: "state.json", interval: Units.Seconds(1.5) } })
Result.isFailure(result) // => true
```
