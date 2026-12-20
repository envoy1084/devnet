# Effect with Vitest

An `@effect/vitest` suite that attaches to the worker's devnet with `DevnetTest.layer` and isolates each test.

## Run it

You need Node 22.19 or later and anvil 1.10.1 (`foundryup --install v1.10.1`).

```sh
pnpm install
pnpm --filter @devnet-examples/effect-vitest test
```

## Files

- [`vitest.config.ts`](vitest.config.ts): the `devnet` plugin, which starts one devnet per worker.
- [`test/devnet.ts`](test/devnet.ts): the declaration, built with `Devnet.make`.
- [`test/counter.test.ts`](test/counter.test.ts): `DevnetTest.layer` and `DevnetTest.isolated` around each test,
  `Devnet.chain` for the chain handle, and `DevnetTest.TestAccount` for the test's own funded account.
- [`test/isolation.test.ts`](test/isolation.test.ts): `DevnetTest.layer(Local, { isolate: true })`. A test writes
  a balance, and the next one starts from the baseline.
- [`test/errors.test.ts`](test/errors.test.ts): a reverting send fails with a `DevnetError`, handled by its
  `ContractReverted` reason with `Effect.catchTag`.
- [`src/contracts.ts`](src/contracts.ts): the ABIs and bytecode of `Counter` and `TimeLock`.
