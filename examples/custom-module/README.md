# Custom setup module

A setup module that deploys a contract once, caches the chain state in `.devnet/cache`, and gives tests its address
and a helper.

## Run it

You need Node 22.19 or later and anvil 1.10.1 (`foundryup --install v1.10.1`).

```sh
pnpm install
pnpm --filter @devnet-examples/custom-module test
```

`pnpm test` runs three steps:

1. `devnet state build` runs the module's `setup` and writes its layer to `.devnet/cache`.
2. `devnet state build --check` builds nothing and fails when a layer is missing or stale. In CI, run it after
   restoring `.devnet/cache` from the CI cache.
3. `DEVNET_CACHE=frozen vitest run` starts the devnet from the cache and fails instead of running `setup` again.

Edit `setup` without bumping `version`, and the cached layer still matches: `version` replaces the text of `setup` in
the cache key. Bump it, and `--check` fails until you build again.

In your own project, the `devnet` script is the `devnet` binary (`devnet state build`). In this repository it runs
the CLI from source, so it works without building the package.

## Files

- [`src/counterModule.ts`](src/counterModule.ts): the module, declared with `module()` from `devnet`. `setup`
  deploys `Counter` with `ctx.deploy`; `expose` adds a `count()` helper.
- [`devnet.config.ts`](devnet.config.ts): the declaration the CLI and the Vitest plugin read.
- [`test/counter.test.ts`](test/counter.test.ts): reads the module's data (`l1.counter.counter.address`), its
  helper and `l1.contracts.Counter`, and shows a write reverted after its test.
- [`vitest.config.ts`](vitest.config.ts): the `devnet` plugin.
