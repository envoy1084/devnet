# Vitest

A Vitest suite that runs every test on a devnet of its worker, isolated by a snapshot and a revert.

## Run it

You need Node 22.19 or later and anvil 1.10.1 (`foundryup --install v1.10.1`).

```sh
pnpm install
pnpm --filter @devnet-examples/vitest test
```

## Files

- [`vitest.config.ts`](vitest.config.ts): the `devnet` plugin from `devnet/vitest/plugin`, which starts one devnet per
  worker before the tests run.
- [`test/devnet.ts`](test/devnet.ts): the declaration the plugin starts and the tests import.
- [`test/isolation.test.ts`](test/isolation.test.ts): a test writes a balance and moves the clock, and the next one
  starts from the baseline. Each test gets an `account` of its own, funded and unused.
- [`test/counter.test.ts`](test/counter.test.ts): deploys from the test's `account` and checks an event with
  `emitWithArgs` from `devnet/assert`.
- [`test/timeLock.test.ts`](test/timeLock.test.ts): checks a custom-error revert with
  `revertWithCustomErrorWithArgs`, then advances the devnet clock past the lock.
- [`src/contracts.ts`](src/contracts.ts): the ABIs and bytecode of `Counter` and `TimeLock`.
