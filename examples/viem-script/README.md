# viem script

A Node script that starts a local chain, deploys a contract with viem, and uses devnet's cheats.

## Run it

You need Node 22.19 or later and anvil 1.10.1 (`foundryup --install v1.10.1`).

```sh
pnpm install
pnpm --filter @devnet-examples/viem-script start
```

Output:

```text
count: 42n
alice: 1000000000000000000000n
advanced: 86400n seconds
count after revert: 42n
```

`pnpm test` runs the same script. It fails when an assertion fails or anvil does not start.

## Files

- [`src/main.ts`](src/main.ts): starts the devnet with `await using`, deploys and calls `Counter` with
  `devnet.l1.client`, then sets a balance, advances the devnet clock, and reverts a write with a snapshot.
- [`src/counter.ts`](src/counter.ts): the contract's ABI and bytecode.
