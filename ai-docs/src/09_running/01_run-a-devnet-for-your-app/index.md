# Running a devnet alongside an application

Use `devnet up` to keep the chains running while you restart the application. The command writes the URLs
assigned at startup so that the app can connect without reserving fixed ports.

Start the devnet before starting a dev server that reads environment variables at launch. Restart the server if
you start a new devnet and its URLs change.

## Before you start

- Node 22.19 or later, devnet and anvil 1.10.1 installed. See [Installation](../../01_devnet/01_installation/index.md).
- An app that reads its RPC URLs from the environment, such as a Vite dev server or a Node script.

## Write the config file

Keep the configuration separate from the module that starts your web server. The CLI imports the exported
declaration when it starts.

`devnet up` reads the **declaration** that `./devnet.config.ts` exports by default. When that file is missing,
it tries `devnet.config.js`, then `devnet.config.mjs`.

```ts
// devnet.config.ts
import { defineDevnet, ethereum, opStack } from "devnet"

export default defineDevnet({ chains: { l1: ethereum(), op: opStack({ parent: "l1" }) } })
```

Node strips the types from a `.ts` config, so it runs without a build step. TypeScript-only syntax, such as an
`enum`, fails to import: compile the config, or run the CLI with Bun or tsx.

Pass another path as the first argument (`devnet up config/local.ts`), and `--export <name>` when the
declaration is a named export.

## Start the devnet

```sh
pnpm exec devnet up
```

```text
devnet: starting "devnet" from /Users/you/app/devnet.config.ts
[05:28:33.768] INFO (#11): devnet: opStack caveat op/no-l1-fee: receipts carry no L1 data fee and L1Block/GasPriceOracle have no code, so viem L1-fee actions fail
[05:28:33.768] INFO (#11): devnet: opStack caveat op/no-blobs: blob transactions are rejected
chain  family    hardfork        chain id  rpc url
l1     ethereum  ethereum:bpo2   31337     http://127.0.0.1:61404
op     opStack   optimism:karst  31338     http://127.0.0.1:61412

manifest  /Users/you/app/.devnet/manifest.json
env file  /Users/you/app/.devnet/.env

Press Ctrl-C to stop.
```

`devnet up` starts every chain and module, then writes two files once all of them are ready. The **manifest**
(`.devnet/manifest.json`) describes the running devnet for other processes. The `.env` file (`.devnet/.env`)
holds the same URLs as environment variables.

Every chain listens on `127.0.0.1` at a port anvil picks, so the URLs change on every run. Restart your app
after you restart `devnet up`.

If the declaration has a [relayer](../../../reference/modules/relayer.md), `devnet up` sets it to `auto`, so
messages move without a `flush()`. Pass `--relayer manual` to keep it manual.

## Read the chains from the `.env` file

The `.env` file has one group of keys per chain, in declaration order, then the dev accounts of the first chain:

```text
# Written by `devnet up` for "devnet"; removed when it stops. Dev keys only: never fund them.
DEVNET_L1_RPC_URL=http://127.0.0.1:61404
DEVNET_L1_WS_URL=ws://127.0.0.1:61404
DEVNET_L1_CHAIN_ID=31337
DEVNET_OP_RPC_URL=http://127.0.0.1:61412
DEVNET_OP_WS_URL=ws://127.0.0.1:61412
DEVNET_OP_CHAIN_ID=31338
DEVNET_ACCOUNT_0_ADDRESS=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
DEVNET_ACCOUNT_0_PRIVATE_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
# DEVNET_ACCOUNT_1 to DEVNET_ACCOUNT_9 follow
```

| Key                              | Holds                                                                                    |
| -------------------------------- | ---------------------------------------------------------------------------------------- |
| `DEVNET_<CHAIN>_RPC_URL`         | The chain's HTTP JSON-RPC URL                                                            |
| `DEVNET_<CHAIN>_WS_URL`          | The chain's WebSocket URL                                                                |
| `DEVNET_<CHAIN>_CHAIN_ID`        | The chain id                                                                             |
| `DEVNET_<CHAIN>_<MODULE>_<KEY>`  | Each value a module publishes, such as `DEVNET_L1_AA_BUNDLER` or `DEVNET_L1_TOKENS_USDC` |
| `DEVNET_ACCOUNT_<i>_ADDRESS`     | The address of dev account `i`                                                           |
| `DEVNET_ACCOUNT_<i>_PRIVATE_KEY` | The private key of dev account `i`                                                       |

Names become upper snake case: a chain named `opMainnet` gives `DEVNET_OP_MAINNET_RPC_URL`. A contract a module
deployed is one key holding its address (`DEVNET_L1_CANONICAL_WETH`, `DEVNET_L1_TOKENS_USDC`). A value nested in
an object gets one key per field (`{ decimals: { USDC: 6 } }` becomes `_DECIMALS_USDC`); arrays are left out.

A Node script loads the file with Node's own `--env-file` flag:

```ts
// scripts/balance.ts
import { createPublicClient, formatEther, http, isAddress } from "viem"

const rpcUrl = process.env.DEVNET_OP_RPC_URL
const address = process.env.DEVNET_ACCOUNT_0_ADDRESS
if (rpcUrl === undefined || address === undefined || !isAddress(address)) {
  throw new Error("Start `devnet up` first: .devnet/.env is missing")
}

const client = createPublicClient({ transport: http(rpcUrl) })
const balance = await client.getBalance({ address })
console.log(`${address} holds ${formatEther(balance)} ETH on chain ${await client.getChainId()}`)
```

```sh
node --env-file=.devnet/.env scripts/balance.ts
```

```text
0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 holds 10000 ETH on chain 31338
```

## Point a Vite app at the devnet

Vite exposes only variables that start with `VITE_`, and reads `.env.development.local` in dev mode. Write the
keys there, under Vite's prefix:

```sh
pnpm exec devnet up --env-prefix VITE_DEVNET_ --env-path .env.development.local
```

The app then reads `import.meta.env.VITE_DEVNET_L1_RPC_URL` and `import.meta.env.VITE_DEVNET_L1_CHAIN_ID`. Start
`devnet up` first, wait for "Press Ctrl-C to stop.", then start the dev server.

> [!WARNING]
> **`devnet up` replaces the `.env` file it writes, and deletes it when it stops.** Keep your own variables in
> another file, such as `.env.local`, and point `--env-path` only at a file devnet owns.

The flag is `--env-path`, not `--env-file`: Node takes `--env-file` for itself wherever it appears on the
command line.

[examples/devnet-up](https://github.com/envoy1084/devnet/tree/main/examples/devnet-up) runs a Vite app against `devnet up` end to end.

## Attach to the devnet from another process

A process that needs more than URLs, such as a script that uses the chain handles and module helpers, attaches
with the manifest and [`attachDevnet`](../../../reference/devnet.md#attachdevnet):

```ts
// scripts/attach.ts
import { attachDevnet } from "devnet"
import { readFileSync } from "node:fs"
import Local from "../devnet.config.ts"

const manifest = JSON.parse(readFileSync(".devnet/manifest.json", "utf8"))
await using devnet = await attachDevnet(Local, manifest)

console.log("l1 block", await devnet.l1.client.getBlockNumber())
```

```text
l1 block 0n
```

Attaching starts nothing. It checks that each chain is still the node the manifest describes, and refuses a
manifest written from another declaration. Leaving the `await using` block closes the clients and leaves the
devnet running.

With Effect, decode the manifest with [`Devnet.Manifest`](../../../reference/effect/Devnet.md#manifest) and provide
[`Devnet.layerAttach`](../../../reference/effect/Devnet.md#layerattach) instead.

## Stop the devnet

Press Ctrl-C (or send `SIGTERM`). `devnet up` stops every chain and module, then deletes the manifest and the
`.env` file, so nothing points at ports another process may reuse.

A `devnet up` killed with `SIGKILL` cannot clean up: its manifest stays, and some anvils can outlive it. The
next `devnet up` replaces a manifest whose first chain no longer answers, and stops the orphaned processes in
the background as it starts. To clean up without starting a devnet, run `devnet sweep`. See [Check your machine](../../10_debugging/01_check-your-machine/index.md#clean-up-after-a-killed-run).

## Configuration options

| Flag                     | Default                 | What it does                                                          |
| ------------------------ | ----------------------- | --------------------------------------------------------------------- |
| `[config]`               | `./devnet.config.ts`    | The config module, then `.js` and `.mjs`                              |
| `--export <name>`        | `default`               | The export that holds the declaration                                 |
| `--manifest <path>`      | `.devnet/manifest.json` | Where to write the manifest                                           |
| `--env-path <path>`      | `.devnet/.env`          | Where to write the `.env` file                                        |
| `--env-prefix <prefix>`  | `DEVNET_`               | The prefix of every `.env` key                                        |
| `--relayer manual\|auto` | `auto`                  | The relayer's mode, when the declaration has one                      |
| `--json`                 | off                     | Print the manifest as JSON on stdout once ready, instead of the table |

Both files are written with mode `0600`, readable by you only. Status lines go to stderr, so `--json` leaves
stdout with the manifest alone.

## Common errors

### `InvalidConfig`: "belongs to a devnet that is still running"

Another `devnet up` already owns that manifest, and its first chain answers. Stop it, or give the second one its
own `--manifest` and `--env-path`.

### `InvalidConfig`: "no config found"

The working directory has no `devnet.config.ts`, `.js` or `.mjs`. Pass the config's path as the first argument.

### `InvalidConfig`: "its export "default" is not a devnet declaration"

The config module does not export a declaration under that name. The message lists the module's exports: pass
the right one with `--export <name>`.

### `InvalidConfig`: "could not be imported"

The config threw while loading, or uses TypeScript-only syntax Node cannot strip, such as an `enum` or a
`namespace`. The message carries the cause.

### The app still talks to the old ports

The URLs change on every `devnet up`. Restart the app, or the dev server, after restarting the devnet.

## Related guides

- [Test a dApp with Playwright](../../02_testing/04_test-a-dapp-with-playwright/index.md)
- [Run a standalone bundler](../../06_account-abstraction/05_run-a-standalone-bundler/index.md)
- [Check and build state in CI](../03_check-and-build-state-in-ci/index.md)
- [Accounts and funding](../../04_accounts/01_accounts-and-funding/index.md)
