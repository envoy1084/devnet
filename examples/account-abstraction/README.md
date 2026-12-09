# Account abstraction

A Vitest suite that sends ERC-4337 user operations from a SimpleAccount through the dev bundler, paid for by the mock
paymaster.

## Run it

You need Node 22.19 or later and anvil 1.10.1 (`foundryup --install v1.10.1`).

```sh
pnpm install
pnpm --filter @devnet-examples/account-abstraction test
```

The first run installs the EntryPoint and the accounts and caches them in `.devnet/cache`. Later runs start from the
cache.

## Files

- [`test/devnet.ts`](test/devnet.ts): the `aa` module with EntryPoint v0.7 and the `simple` account.
- [`test/userOperation.test.ts`](test/userOperation.test.ts): sends a user operation with viem's `BundlerClient`
  (`l1.aa.bundler.client({ account, sponsor: true })`), checks the receipt and the transfer, and checks the
  paymaster paid with `userOpSponsored` from `devnet/assert`. A second test uses devnet's `sendUserOperation`.
- [`vitest.config.ts`](vitest.config.ts): the `devnet` plugin. The bundler and paymaster run in the main process,
  and workers reach them over HTTP.
