# devnet up

An app-shaped project: `devnet up` runs the devnet from `devnet.config.ts`, and a script connects to it through the
`.env` and manifest files it writes.

## Run it

You need Node 22.19 or later and anvil 1.10.1 (`foundryup --install v1.10.1`).

Start the devnet in one terminal:

```sh
pnpm install
pnpm --filter @devnet-examples/devnet-up devnet
```

Run the script in another:

```sh
pnpm --filter @devnet-examples/devnet-up start
```

Output:

```text
chains: l1
USDC: 0x0eb7915C99D8CC98a4c190eE9e181DF8a6fC3cff supply 0
sent 1 ETH in block 2n
```

Press Ctrl-C in the first terminal to stop the devnet. It removes `.devnet/manifest.json` and `.devnet/.env`.

`pnpm test` does both steps in one process: it starts `devnet up`, waits for its ready line, runs the script, and
sends SIGINT.

In your own project, the `devnet` script is `devnet up`, the `devnet` binary. In this repository it runs the CLI
from source (`node node_modules/devnet/src/cli/main.ts up`), so it works without building the package.

## Files

- [`devnet.config.ts`](devnet.config.ts): the declaration `devnet up` reads by default: one chain and a mock USDC
  from the `tokens` module.
- [`src/main.ts`](src/main.ts): loads `.devnet/.env` with `process.loadEnvFile`, reads `.devnet/manifest.json`, and
  sends a transaction with a viem client built from `DEVNET_L1_RPC_URL`, `DEVNET_L1_CHAIN_ID` and a dev account's
  key.
- [`scripts/test.ts`](scripts/test.ts): the test, which starts and stops `devnet up` around the script.

The `.env` keys are `DEVNET_<CHAIN>_RPC_URL`, `_WS_URL` and `_CHAIN_ID` per chain, one key per module value (the
USDC address is `DEVNET_L1_TOKENS_SETUP_DATA_USDC_CONTRACT_ADDRESS`), and `DEVNET_ACCOUNT_<i>_ADDRESS` and
`_PRIVATE_KEY` for the dev accounts.
