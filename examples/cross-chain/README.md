# Cross-chain

A Vitest suite that deposits ETH from an L1 to an OP Stack L2 and relays it with devnet's relayer.

## Run it

You need Node 22.19 or later and anvil 1.10.1 (`foundryup --install v1.10.1`).

```sh
pnpm install
pnpm --filter @devnet-examples/cross-chain test
```

## Files

- [`test/devnet.ts`](test/devnet.ts): the bundled superchain genesis (`superchain`), an `ethereum` L1 and an
  `opStack` L2, and the `relayer` module with the `opDeposits` route.
- [`test/deposit.test.ts`](test/deposit.test.ts): sends the deposit with viem's `depositTransaction`, relays it with
  `devnet.relayer.flush()`, and checks the L2 transaction hash and the recipient's L2 balance.
- [`vitest.config.ts`](vitest.config.ts): the `devnet` plugin.

The relayer is in `manual` mode: nothing reaches the L2 until you call `flush()`.
