# Checking deployment state in CI

Use `devnet state build` when the test suite shares an expensive deployment. Build the state when its inputs
change and use `--check` in CI to catch a missing or stale layer.

Check the cache before running the suite. A test run that rebuilds a missing layer can otherwise hide a file you
forgot to commit.

## Before you start

- devnet and anvil 1.10.1 installed, locally and in CI. See [Installation](../../01_devnet/01_installation/index.md).
- A declaration with at least one **setup module**. See [Modules](../../08_modules/01_modules/index.md).

## Build the cache

Build the cache from the same declaration and inputs the test job uses. For example, compile any contract
artifacts that a setup module reads before building the state.

Each setup module's state on each chain is cached as one **layer** under `.devnet/cache`. `devnet state build`
starts the declaration once, lets every setup module run or reuse its layer, and stops:

```ts
// devnet.config.ts
import { defineDevnet, ethereum } from "devnet"
import { tokens } from "devnet/modules/tokens"

export default defineDevnet({
  chains: { l1: ethereum() },
  modules: [tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } })]
})
```

```sh
pnpm exec devnet state build
```

```text
module  chain  key           size      status
tokens  l1     11c40098c79e  15.2 KiB  built

1 built, 0 cached, in /Users/you/app/.devnet/cache (270 ms)
```

A second run builds nothing and reports the layer as `cached`. A layer's key covers the layer before it, the
module's name, version and options, the chain's declaration and the anvil version. Editing a module's options
gives a new key, so the next build adds a layer.

## Commit the cache

Commit `.devnet/cache` and ignore the files `devnet up` writes next to it:

```text
# .gitignore
.devnet/manifest.json
.devnet/.env
```

Old layers stay in the directory after a module changes. `devnet state build --force` deletes the cache
directory first and builds every layer again, so the directory holds only the current ones.

A config module with several declarations builds them in one run: `--export Mainnet,Sepolia` builds each export in
order into the same directory. `--force` deletes the directory once, before the first, so every export's layers
stay.

`devnet state build --determinism` builds every layer twice, each time into a fresh temporary directory, and exits
with code 1 when a file differs between the two builds. A layer that depends on the clock, the machine or the run
would make its cache key lie. Run it after changing a setup module.

## Check the cache in CI

`devnet state build --check` builds nothing. It exits with code 1 when a layer is missing or stale:

```sh
pnpm exec devnet state build --check
```

Output, after changing `decimals` to `18` without rebuilding:

```text
  [l1] /Users/you/app/.devnet/cache/21fc32bb808c538346f39dc6d4b7ef7af375dfd429869645192caabc78604e94/layer.state.json.gz: cache has no valid layer for module "tokens" on chain "l1" (missing); DEVNET_CACHE=frozen never builds one
state build --check: failed
```

The message names the module and the chain. "missing" means the key changed, such as an edited option; "an input
changed" means a file the setup read, such as a contract artifact, has a new hash. Rebuild locally and commit.

Once every layer is valid, it prints:

```text
state build --check: every layer of "devnet" is cached and valid
```

## Freeze the cache for the tests

Set `DEVNET_CACHE=frozen` for the test step too. A test run then fails on a missing or stale layer with
`StateInvalid` instead of quietly running setup.

| `DEVNET_CACHE`  | Setup modules                                        |
| --------------- | ---------------------------------------------------- |
| `use` (default) | Reuse valid layers, build missing ones               |
| `frozen`        | Reuse valid layers, fail on a missing or stale one   |
| `off`           | Never read or write the cache; setup runs every time |

`DEVNET_CACHE_DIR` moves the cache to `$DEVNET_CACHE_DIR/modules`; `--out <dir>` sets the directory for one
command. The CLI commands choose their own mode and ignore `DEVNET_CACHE`.

A GitHub Actions job that checks the cache and runs the tests against it:

```yaml
# .github/workflows/test.yml
name: Test
on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    env:
      DEVNET_CACHE: frozen
    steps:
      - uses: actions/checkout@v7
      - uses: pnpm/action-setup@v6
      - uses: actions/setup-node@v7
        with:
          node-version: 22
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - uses: foundry-rs/foundry-toolchain@v1
        with:
          version: v1.10.1
      - run: pnpm exec devnet doctor --config devnet.config.ts
      - run: pnpm exec devnet state build --check
      - run: pnpm test
```

Pin the same anvil version in CI as on your machine. The anvil version is part of every layer's key, so another
version finds no valid layer.

## Capture contracts from a live chain

A [`capture`](../../../reference/modules/capture.md#capture) module copies the state real contracts read at a
pinned block. `devnet capture` runs only the declaration's capture modules against their fork RPCs, and caches
the result with the other layers:

```ts
// capture.config.ts
import { defineDevnet, ethereum } from "devnet"
import { capture } from "devnet/modules/capture"
import { encodeFunctionData, erc20Abi } from "viem"

const usdc = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"

export default defineDevnet({
  chains: { l1: ethereum() },
  modules: [
    capture({
      chains: ["l1"],
      fork: { url: process.env.ETH_RPC ?? "", blockNumber: 21_000_000n },
      samples: [{
        label: "supply",
        to: usdc,
        data: encodeFunctionData({ abi: erc20Abi, functionName: "totalSupply" })
      }],
      contracts: { USDC: { address: usdc, abi: erc20Abi } }
    })
  ]
})
```

```sh
pnpm exec devnet capture capture.config.ts --load-env .env.local
```

```text
module   chain  key           status
capture  l1     f17652c26509  captured
```

`--load-env <file>` loads an env file before the config is imported, so `process.env.ETH_RPC` is set when the
declaration reads it. A capture already in the cache reports `cached` and makes no RPC call.

> [!CAUTION]
> **Keep fork RPC URLs out of the config and the repository.** Read them from the environment and load them with
> `--load-env`. The URL never enters the cache key, and devnet reduces URLs to their host in its output, so the
> committed cache and the CI logs hold no API key.

In CI, check the captures without any RPC:

```sh
pnpm exec devnet capture capture.config.ts --verify-only
```

```text
capture --verify-only: capture cached and valid
```

`--verify-only` fails with code 1, as `state build --check` does, when a capture is missing or stale. Pin the
block in the config, not in the environment: the block is part of the key, and CI has no env file to read it
from. `devnet state build --check` checks capture layers too, so a CI job that runs it needs no separate capture
step.

To capture again at the same block, pass `--refresh`. It deletes the cached captures, and the layers built on
them, before capturing.

## Configuration options

| Command              | Flag            | What it does                                                                    |
| -------------------- | --------------- | ------------------------------------------------------------------------------- |
| `devnet state build` | `--check`       | Build nothing; exit 1 when a layer is missing or stale                          |
|                      | `--force`       | Delete the cache directory first, then build every layer                        |
|                      | `--determinism` | Build every layer twice in fresh directories; exit 1 when a file differs        |
| `devnet capture`     | `--load-env`    | Load an env file before importing the config                                    |
|                      | `--verify-only` | Check the cached captures without any RPC; exit 1 when one is invalid           |
|                      | `--refresh`     | Delete the cached captures and capture again                                    |
| Both                 | `--out <dir>`   | The cache directory (default `$DEVNET_CACHE_DIR/modules`, else `.devnet/cache`) |
|                      | `--export`      | The export that holds the declaration (default `default`); `state build` takes  |
|                      |                 | several, comma-separated                                                        |
|                      | `--json`        | Print the report as JSON                                                        |

Both commands take the config path as their first argument, as `devnet up` does.

## Common errors

### `state build --check: failed` with "(missing)"

The declaration changed since the cache was built: a module's options or version, a chain, or the anvil version.
Run `devnet state build` with the same anvil version as CI, and commit the new layer.

### `state build --check: failed` with "(an input changed)"

A file the module's setup read, such as a compiled artifact, has changed. Rebuild the contracts, run `devnet
state build`, and commit both.

### `StateInvalid` in a test run with `DEVNET_CACHE=frozen`

The tests found no valid layer for a module. Run `devnet state build --check` before the tests to get the same
failure earlier, with the module and chain named.

### `ForkUnavailable`: "fork RPC at … is unreachable"

`devnet capture` could not reach the fork URL. Check the env file passed to `--load-env`, and that the provider
serves archive state at the pinned block.

### `CaptureMismatch`

A sample answers differently on the copy than on the source. The copy holds only what the samples read; add the
missing sample, or use `verify: "code"` for results that depend on time.

### `InvalidConfig`: "has no capture modules"

`devnet capture` was given a declaration without a `capture` module. Pass the config that declares the captures,
or use `devnet state build` for other setup modules.

### `--refresh` failed and the capture is gone

`--refresh` deletes the cached capture before it forks. Fix the RPC and run `devnet capture` again, or restore
`.devnet/cache` from git.

## Related guides

- [Run a devnet for your app](../01_run-a-devnet-for-your-app/index.md)
- [Check your machine](../../10_debugging/01_check-your-machine/index.md)
- [Modules](../../08_modules/01_modules/index.md)
- [Troubleshooting](../../10_debugging/03_troubleshooting/index.md)
