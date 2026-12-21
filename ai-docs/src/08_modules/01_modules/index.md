# Modules

Use a setup module to prepare state that several tests need, such as a deployed vault and its accepted assets.
Use a process module for a service that has to keep running while the test interacts with it.

A module can add methods and contracts to the chain handle. TypeScript infers the fields from the modules you
include in the declaration.

```ts
// devnet.config.ts
import { defineDevnet, ethereum, module } from "devnet"
import { parseEther } from "viem"

const treasury = module({
  name: "treasury",
  chains: ["l1"],
  setup: async (ctx) => {
    const address = "0x8ba1f109551bD432803012645Ac136ddd64DBA72"
    await ctx.send({ to: address, value: parseEther("50") })
    return { address, budget: parseEther("50") }
  },
  expose: (ctx, data) => ({
    balance: () => ctx.client.getBalance({ address: data.address })
  })
})

export default defineDevnet({ chains: { l1: ethereum() }, modules: [treasury] })
```

```ts
// main.ts
import { createDevnet } from "devnet"
import Local from "./devnet.config.ts"

await using devnet = await createDevnet(Local)
devnet.l1.treasury.budget // => 50000000000000000000n, the data setup returned
await devnet.l1.treasury.balance() // => 50000000000000000000n, a helper from expose
```

## Setup modules

A setup module has two halves:

- `setup` runs once on each chain the module lists, before the baseline. It deploys, sends and writes storage through
  `ctx`, and returns data: addresses, numbers, contract references. The data must be JSON-safe (bigints allowed),
  because devnet caches it and sends it to other processes.
- `expose` runs in every process that uses the devnet and turns the data into helpers. It reads; it never writes.

The data and the helpers appear at `devnet.<chain>.<module>`, typed from the module. Every contract `setup`
deployed
with a label also appears at `devnet.<chain>.contracts.<label>`. A module lists the modules it builds on in
`dependsOn`
and reads their outputs from `ctx.modules`.

`setup` is deterministic: `ctx.deploy` uses CREATE2 with a salt from the module's name and the label, so an address
never moves when you add another module. devnet ships the setup modules `tokens`, `feeds`, `canonical`,
`safe`, `capture` and `aa` under `devnet/modules/*`. See [Write a setup module](../02_write-a-setup-module/index.md).

## The module cache

Each setup module on each chain is a **layer**: the chain's state after that module's setup, saved in
`.devnet/cache`.
The next start loads the deepest valid layer and runs no setup.

```mermaid
flowchart LR
  G[Chain genesis] --> T[tokens layer]
  T --> F[feeds layer]
  F --> V[vault layer]
  V --> B[Baseline]
```

A layer's key is its content: the layer before it, the module's identifier, name, `version` and options, the
chain's
declaration and the anvil version. Without a `version`, an inline module's key includes the text of `setup`, so
editing `setup` rebuilds that layer and the layers after it, and nothing before it. Files `setup` read, such as
artifacts, are hashed again on every run.

A fork without a pinned `blockNumber` follows its upstream, so it is never cached. A pinned fork's layers are
keyed by
chain id and block, never by URL.

`DEVNET_CACHE` chooses how the cache is used:

| `DEVNET_CACHE` | Effect                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------ |
| `use`          | The default. Loads valid layers and builds the missing or stale ones                             |
| `frozen`       | For CI with a restored cache. Builds nothing; a missing or stale layer fails with `StateInvalid` |
| `off`          | Neither reads nor writes the cache; every setup runs                                             |

`DEVNET_CACHE_DIR` moves the cache. `devnet state build` builds every layer ahead of time, and `--check`
verifies them.
See [Cache module state](../04_cache-module-state/index.md).

> [!WARNING]
> **The text of `setup` does not cover the functions it calls.** After you edit a helper that `setup` calls, bump the
> module's `version`, or the cache keeps serving the old state.

## Process modules

A process module starts something that lives as long as the devnet: the `aa` module's dev bundler and paymaster,
the
`relayer`, a Docker stack. It starts after its chains and the modules it depends on, and stops before them. It can:

- add fields to its chains' handles (`devnet.l1.aa.bundler.url`) and to the devnet handle (`devnet.relayer`);
- register isolation participants, so its state reverts with the chains;
- add log lines to the devnet's logs and entries to its manifest.

Process modules are written with the Effect API, as [`Module.define`](../../../reference/effect/Module.md). A setup module
can have a process half too: [`SetupModule.define`](../../../reference/effect/SetupModule.md)'s `start` runs in every devnet
that starts. See [Write a process module](../03_write-a-process-module/index.md).

## Modules across processes

The **manifest** of a running devnet carries each setup module's data. A Vitest worker or a Playwright worker that
attaches to a slot reads the data from the manifest and runs `expose`; it never runs `setup`. A process module's
`attach` half connects to the process the main process started, such as the bundler's URL. That is why `setup` data
must be JSON-safe: a `Date`, a `Map` or a function fails with the path to the value.

## Related guides

- [Write a setup module](../02_write-a-setup-module/index.md): a module of your own, with types.
- [Add tokens and price feeds](../../04_accounts/03_add-tokens-and-price-feeds/index.md): the built-in setup modules.
- [Cache module state](../04_cache-module-state/index.md): the cache in development and CI.
