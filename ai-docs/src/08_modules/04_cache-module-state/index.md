# Caching a setup module

A setup module can reuse the state produced by a previous run. The cache key needs to change whenever an input
can change the result, including files the setup code reads.

Run the build twice with the same inputs, then change one input. Check which layers rebuild before relying on
the cache in CI.

## Before you start

- A declaration with setup modules: see [Write a setup module](../02_write-a-setup-module/index.md).
- The declaration in `devnet.config.ts`, or a path to pass to the `devnet` command.

## Build the cache

Build a cold cache once to see which modules contribute state. A second build with unchanged inputs should reuse
the same layers.

The first run populates the cache automatically. You can also build it without starting the application.

```sh
pnpm devnet state build
```

Output for a declaration with the `tokens` module and a `vault` module on one chain:

```text
module  chain  key           size      status
tokens  l1     11c40098c79e  15.2 KiB  built
vault   l1     6b5a6ddf844b  7.5 KiB   built

2 built, 0 cached, in /home/dev/app/.devnet/cache (241 ms)
```

Each row is a **layer**: one setup module's state on one chain, stored as a slim state file under
`.devnet/cache/<key>/`. A second run starts each chain from its deepest valid layer and runs no setup.

## Keep the setup's history

A slim layer keeps every account and the head block, not the blocks before it: on a chain started from the cache,
`eth_getLogs` finds none of the setup's events, and an indexer has no history to read. Declare the devnet with
`cache: { kind: "full" }` to keep every block, transaction and receipt in each layer:

```ts
import { Chain, Devnet } from "devnet/effect"
import { tokens } from "devnet/modules/tokens"

export class Local extends Devnet.make("local", { cache: { kind: "full" } })
  .add({ l1: Chain.ethereum() })
  .enable(tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } }))
{}
```

`defineDevnet({ cache: { kind: "full" }, … })` takes the same option. A chain started from a full layer has the
blocks with their original hashes, the receipts and the logs, so event reads from block 0 return what setup
emitted. Isolated copies (`Devnet.layerIsolated`) start from a full baseline too. Full layers are larger than slim
ones and have keys of their own, so switching the kind rebuilds the cache.

## Inputs that invalidate a cached layer

A layer's key includes:

- the key of the layer before it on the same chain, and the keys of its dependencies;
- the module's `identifier`, name, `version` (for an inline module, a hash of the text of `setup`) and options;
- the files and values declared in its `inputs`;
- the chain's declaration (family, chain id, hardfork, source, anvil options) and the devnet's `accounts`;
- the anvil version and commit, the devnet version, and the cache kind when it is `"full"`.

The files setup read through `ctx.artifact` and `ctx.readFile` are checked again on every run. A changed
artifact after `forge build` rebuilds the layer, even though its key is the same.

Editing one module rebuilds its layer and the layers after it on the same chains. After editing `vault`'s setup:

```text
module  chain  key           size      status
tokens  l1     11c40098c79e  15.2 KiB  cached
vault   l1     6b5a6ddf844b  7.5 KiB   cached
vault   l1     cae38efccb7c  7.5 KiB   built

1 built, 2 cached, in /home/dev/app/.devnet/cache (322 ms)
```

`tokens` was not rebuilt. The `6b5a6ddf844b` layer is the previous `vault` layer: devnet never deletes layers,
so remove the directory or run `devnet state build --force` to drop old ones.

A fork without a pinned `blockNumber` follows its upstream, so its modules are never cached. A pinned fork is
keyed by its chain id and block, never by its URL. See [Fork a live chain](../../03_chains/02_fork-a-live-chain/index.md).

> [!WARNING]
> **Values recorded with `ctx.input` are not checked again on later runs.** They join the key when the layer is
> written, but checking them would mean running setup. Declare values that change between runs in the module's
> `inputs`, where the key includes them before setup runs.

## Choose a cache mode

`DEVNET_CACHE` sets how setup modules use the cache:

| Value           | Behavior                                                                |
| --------------- | ----------------------------------------------------------------------- |
| `use` (default) | Reads the cache and builds what is missing or stale                     |
| `frozen`        | Reads the cache and fails on a missing or stale layer; never runs setup |
| `off`           | Neither reads nor writes the cache; every setup runs                    |

`DEVNET_CACHE_DIR` moves the cache to its `modules` directory. It is the same variable that locates downloaded
binaries, so `DEVNET_CACHE_DIR=/var/cache/devnet` puts layers in `/var/cache/devnet/modules`. Without it the
cache is `.devnet/cache` in the working directory.

With Effect, provide [`SetupModule.CacheMode`](../../../reference/effect/SetupModule.md#cachemode) and
[`SetupModule.CacheDirectory`](../../../reference/effect/SetupModule.md#cachedirectory) instead of the variables:

```ts
// src/frozen.ts
import { Devnet, SetupModule } from "devnet/effect"
import { Effect } from "effect"
import { Local } from "./devnet.ts"

export const program = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  return yield* l1.use((client) => client.getBlockNumber())
}).pipe(Effect.provideService(SetupModule.CacheMode, "frozen"))
```

```ts
// src/devnet.ts
import { Chain, Devnet } from "devnet/effect"
import { tokens } from "devnet/modules/tokens"

export class Local extends Devnet.make("local")
  .add({ l1: Chain.ethereum() })
  .enable(tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } }))
{}
```

## Commit the cache for CI

Layers are deterministic: the same state gives the same bytes, so a committed cache diffs only when state
changes. Commit `.devnet/cache` and ignore the rest of `.devnet`, where `devnet up` writes its manifest and
`.env`:

```text
# .gitignore
.devnet/*
!.devnet/cache/
```

In CI, check the committed cache before the tests and run them frozen:

```sh
pnpm devnet state build --check
DEVNET_CACHE=frozen pnpm test
```

`--check` builds nothing and fails when a layer is missing or stale:

```text
  [l1] /home/dev/app/.devnet/cache/cae38efccb7c5d6a619986286c19835d9443a82a71b75f5b35f7da7760eeccb9/layer.state.json.gz: cache has no valid layer for module "vault" on chain "l1" (missing); DEVNET_CACHE=frozen never builds one
state build --check: failed
```

Run `pnpm devnet state build` locally and commit the new layer. CI must run the anvil build the cache was built
with: `foundryup --install v1.10.1` installs the same commit everywhere. See [Check and build state in CI](../../09_running/03_check-and-build-state-in-ci/index.md).

## Configuration options

| Flag              | Meaning                                                            |
| ----------------- | ------------------------------------------------------------------ |
| `[config]`        | The declaration's module; `./devnet.config.ts` by default          |
| `--export <name>` | The export holding the declaration, when it is not the default one |
| `--out <dir>`     | The cache directory; overrides `DEVNET_CACHE_DIR`                  |
| `--check`         | Builds nothing; fails on a missing or stale layer                  |
| `--force`         | Deletes the cache directory first, so every layer is built again   |
| `--json`          | Prints the layers as JSON                                          |

## Common errors

### `StateInvalid`: cache has no valid layer

`DEVNET_CACHE=frozen` or `--check` found a layer `missing` (a key changed) or with `an input changed` (a file
setup read changed). Run `pnpm devnet state build` and commit the result.

### `CodeMismatch` in frozen mode

Frozen mode checks every cached contract's code against the hash its setup recorded. A mismatch means the
layer's files were changed by hand or by another tool: rebuild with `pnpm devnet state build --force`.

### `InvalidConfig`: `DEVNET_CACHE`

The variable holds something other than `use`, `frozen` or `off`.

### Setup runs on every run

The chain is a fork without a pinned `blockNumber`, `DEVNET_CACHE` is `off`, or devnet runs from another working
directory. Cached file paths are relative to the working directory, so run devnet from the project root.

### A setup change does not take effect

The module has a fixed `version`, or the change is in a function setup calls, which the key does not include.
Bump `version`.

## Related guides

- [Check and build state in CI](../../09_running/03_check-and-build-state-in-ci/index.md)
- [Write a setup module](../02_write-a-setup-module/index.md)
- [Save and load chain state](../../03_chains/05_save-and-load-chain-state/index.md)
- [Modules](../01_modules/index.md)
