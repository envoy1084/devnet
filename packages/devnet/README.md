# devnet

Local blockchain environments for [viem](https://viem.sh), built on [Effect](https://effect.website).

`devnet` starts and manages local chains (anvil), account-abstraction infrastructure (EntryPoints,
bundlers, a paymaster) and Tempo, and hands you plain viem clients, transports and chains. The core
is written in Effect; most users work with the Promise API at the package root, and Effect users
import from `devnet/effect`.

> [!WARNING]
> `devnet` is under active development. The current release contains the error model and the
> process foundations (binaries, logs, ports, readiness); the chain lifecycle, viem helpers and
> test-runner integrations are on the way.

## Install

```sh
pnpm add -D devnet effect @effect/platform-node viem
```

`effect`, `@effect/platform-node` and `viem` are peer dependencies: install them next to `devnet`.

## Installing anvil

devnet runs [anvil](https://getfoundry.sh) 1.10.1 or newer. Install it with Foundry:

```sh
curl -L https://foundry.paradigm.xyz | bash
foundryup --install v1.10.1
```

devnet looks for anvil in this order and uses the first one it finds:

1. a path you pass explicitly;
2. `DEVNET_ANVIL_BINARY`;
3. Foundry's install directory: `$FOUNDRY_DIR/bin`, then `~/.foundry/bin`;
4. `PATH`;
5. a download of the pinned release, only when `DEVNET_DOWNLOAD=1`. The archive's sha256 is checked
   against a digest pinned in devnet, and the binary is kept in `DEVNET_CACHE_DIR` (default
   `$XDG_CACHE_HOME/devnet`, then `~/.cache/devnet`).

An older anvil fails with the command that installs a supported one. Rundler follows the same rules
with `DEVNET_RUNDLER_BINARY`.

## Anvil options

Every option of anvil 1.10.1 is typed in `AnvilOptions`, grouped by what it controls, with units that
cannot be mixed up (`Units.Seconds`, `Units.Millis`, `Units.Ether`, `Units.Wei`):

| Group           | Options                                                                                                                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `server`        | `port`, `host`, `cors`, `noRequestSizeLimit`, `ipc`, `cachePath`, `configOut`, `threads`, `profile`                                                                            |
| `accounts`      | `count`, `balance`, `mnemonic` (phrase, random or seed), `derivationPath`, `fund`, `autoImpersonate`                                                                           |
| `chain`         | `id`, `hardfork`, `genesis`, `genesisTimestamp`, `genesisNumber`, `slotsInAnEpoch`                                                                                             |
| `mining`        | `coalesce` (default), `auto`, `manual` or `interval`, plus `order` and `maxTransactions`                                                                                       |
| `fork`          | set through `Source.fork`                                                                                                                                                      |
| `state`         | `path` or `load`/`dump`, `interval`, `preserveHistorical`, `pruneHistory` or `maxPersistedStates`, `transactionBlockKeeper`                                                    |
| `evm`           | `gasLimit`, `txGasLimit`, `gasPrice`, `baseFee`, `disableMinPriorityFee`, `codeSizeLimit`, `memoryLimit`, `stepsTracing`, `disableCreate2Deployer`, `disablePoolBalanceChecks` |
| `tempo`, `base` | the network-specific options                                                                                                                                                   |
| `logging`       | `verbosity`, `quiet`, `format`, `color`, `printTraces`, `disableConsoleLog`                                                                                                    |

Combinations anvil rejects do not type-check (two mnemonic sources, a fork block and a fork
transaction) or fail before anvil starts with an `InvalidConfig` error naming the option.

devnet's defaults keep tests deterministic, and each can be overridden:

- `--port 0` (anvil picks a free port, which devnet reads back), `--host 127.0.0.1`, `--threads 1`;
- an explicit hardfork (anvil's own default changes between releases);
- genesis at 2026-01-01T00:00:00Z and a fixed block interval, so block `n` is at genesis plus `n`
  intervals;
- automine with a 20 ms coalescing window, so transactions sent together usually share a block (under
  heavy load they can span two; tests that assert exact blocks use `mining: { mode: "manual" }`);
- a zero base fee (except on Tempo), no request-size limit, no colour.

`extraArgs` passes anything else to anvil. A flag devnet already emits is rejected in every spelling
(`--port`, `-p`, `-p0`, `--port=1`, aliases), because anvil rejects repeated flags; set the option
instead. `pnpm anvil-flags` checks devnet's flag table against `anvil --markdown-help`.

## Families and hardforks

A chain's family decides anvil's network and the hardforks it accepts:

| Family     | anvil                              | `"mainnet"` hardfork |
| ---------- | ---------------------------------- | -------------------- |
| `ethereum` | default network                    | `bpo2`               |
| `opStack`  | `--network optimism`               | `karst`              |
| `base`     | `--network base` (release builds)  | `denim`              |
| `tempo`    | `--network tempo`                  | `T13`                |
| `monad`    | `--network monad` (release builds) | `MonadTen`           |
| `celo`     | `--celo`                           | `bpo2`               |

Hardforks are typed per family (`prague` is not an OP Stack hardfork), accept aliases (`pectra`,
`fusaka`), and `"mainnet"` resolves to the fork the network's main chain runs, from a table versioned
with anvil. `latest` is rejected. Presets (`Family.presets.unichain`, `linea`, …) pin a real chain's id
and hardfork; pins marked `preset/unsourced` are estimates.

## Sources

A chain starts from `Source.empty()`, a genesis (`Source.genesis({ path })` or `({ json })`), a saved
state (`Source.state(path)`; `.json.gz` files are decompressed first, since anvil reads plain JSON
only), or a fork (`Source.fork({ url, blockNumber })`, with `state` to load a dump on top). Fork URLs
and headers stay `Redacted` and are removed from anvil's logs and devnet's errors. anvil reads the chain
id from the first fork URL only, so that one must be reachable; anvil has no environment form for fork
URLs, so they appear on its command line.

## Processes and cleanup

Every process devnet starts (anvil, bundlers, helper servers) runs in its own process group and is
owned by an Effect scope. When the scope closes, because a test finished, failed, timed out or was
interrupted, devnet sends the group `SIGTERM` and `SIGKILL` after `ForceKillAfter` (5 seconds by
default), so a half-started chain is never left running.

- **Ctrl-C.** Run Effect programs with `NodeRuntime.runMain` from `@effect/platform-node`: `SIGINT`
  and `SIGTERM` interrupt the program, its scopes close and every devnet process stops before it
  exits.
- **Hard kills.** If the owning program dies without running finalizers (`SIGKILL`, `process.exit`),
  its processes keep running. Each one has a pid file in `DEVNET_STATE_DIR` (default
  `<tmpdir>/devnet-<uid>`), and `Backend.sweep()` stops the processes whose owner is gone. The
  process backend sweeps automatically when it starts.
- **Crashes.** A process that dies on its own is reported as a `ProcessCrashed` error with its exit
  code or signal and its last 50 output lines; stopping a devnet is never reported as a crash.
- **Load.** `ResourceBudget.layer(ResourceBudget.fromCores())` limits how many processes run and start
  at once, so a test run on a small CI runner queues its chains instead of timing out.
- **Prewarm.** `Backend.prewarm(spec, { size })` starts chains ahead of time and hands them out ready.

Windows support is best effort: processes are stopped with `taskkill /T`, and `sweep` only reports.

## Errors

Every devnet failure is a `DevnetError` with a tagged `reason`, such as `BinaryNotFound`,
`StartupTimeout`, `ProcessCrashed` or `PortUnavailable`. Messages never contain secrets: fork URLs
are shortened to their host and API keys are redacted. Errors from viem calls are not wrapped.

```ts
import { isDevnetError } from "devnet"

try {
  // start a devnet (coming soon)
} catch (error) {
  if (isDevnetError(error) && error.reason._tag === "BinaryNotFound") {
    console.error(error.message)
    // anvil not found (searched: ~/.foundry/bin/anvil, PATH); install it with: foundryup --install v1.10.1
  }
}
```

With Effect, handle the reasons you care about and let the rest propagate. The reason union is
open: new reasons arrive in minor releases, so keep a default branch instead of matching
exhaustively.

```ts
import { DevnetError } from "devnet/effect"
import * as Effect from "effect/Effect"

declare const start: Effect.Effect<void, DevnetError.DevnetError>

const program = start.pipe(
  Effect.catchReasons("DevnetError", {
    BinaryNotFound: (reason) => Effect.logError(reason.message),
    PortUnavailable: (reason) => Effect.logError(`port ${reason.port} is taken`)
  }, (reason) => Effect.logError(`devnet failed: ${reason.message}`))
)
```

## License

[Apache-2.0](./LICENSE)
