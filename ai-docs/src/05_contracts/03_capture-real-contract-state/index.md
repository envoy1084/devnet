# Capturing a contract for offline tests

Use a capture when you know which contracts and storage reads a test needs. Record them against a pinned fork
and reuse the result locally.

Include the reads your application makes after the first write. For example, reading a pool quote can touch
different storage slots after a swap. Compare the same sequence against the fork before using the capture
offline.

## Before you start

- An RPC URL for the source chain that serves state at the block you pin. Blocks older than about 128 need an archive
  node.
- anvil 1.10.1. The capture forks the source with it during setup.
- The URL in an environment variable, such as `ETH_RPC`. Never write it in the config.
- The pinned block's timestamp, such as `ETH_BLOCK_TIME` (`cast block 21000000 --field timestamp`), for the target
  chain's start.

## Declare a capture

Choose sample calls from the application itself. A call to `balanceOf` for one holder only exercises the storage
needed for that holder.

Add the [`capture`](../../../reference/modules/capture.md#capture) module with a fork at a pinned block, the
**samples** (calls whose reads define what gets copied) and the contracts that must exist afterwards:

```ts
// devnet.config.ts
import { defineDevnet, ethereum } from "devnet"
import { capture } from "devnet/modules/capture"
import { encodeFunctionData, erc20Abi } from "viem"

const usdc = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
const holder = "0x000000000000000000000000000000000000dEaD"
// Block 21,000,000's timestamp: the copy starts at the source's time.
const forkTime = BigInt(process.env.ETH_BLOCK_TIME!)

export default defineDevnet({
  chains: { l1: ethereum({ chainId: 1, anvil: { chain: { genesisTimestamp: forkTime } } }) },
  modules: [
    capture({
      chains: ["l1"],
      fork: { url: process.env.ETH_RPC!, blockNumber: 21_000_000n },
      samples: [
        { label: "supply", to: usdc, data: encodeFunctionData({ abi: erc20Abi, functionName: "totalSupply" }) },
        {
          label: "holder balance",
          to: usdc,
          data: encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [holder] })
        }
      ],
      contracts: { USDC: { address: usdc, abi: erc20Abi } }
    })
  ]
})
```

The target chain uses the source's chain id, 1. Contracts that cache an EIP-712 domain bound to the chain id
then behave as on the source; with another id, devnet logs a warning.

The target chain also starts at the fork block's time, so signatures, time locks and validity windows the samples
passed on the source still pass on the copy. `devnet capture` warns when a captured state starts at another time.

## Run the capture

Start the devnet as usual. The first start captures; later starts load the result from the cache:

```ts
// test/usdc.ts
import { createDevnet } from "devnet"

import Local from "../devnet.config.ts"

await using devnet = await createDevnet(Local)

devnet.l1.capture.source // => { chainId: 1, blockNumber: 21000000n, timestamp: 1729…n }
await devnet.l1.capture.USDC.read.totalSupply() // => USDC's supply at block 21,000,000
await devnet.l1.contracts.USDC.read.balanceOf(["0x000000000000000000000000000000000000dEaD"])
```

During setup, devnet:

1. Forks the source at the pinned block, in a separate anvil.
2. Traces each sample with `prestateTracer`.
3. Copies the code, storage and nonces the samples read to the same addresses on the target chain. Balances are
   copied only with `copy: { balances: true }`.
4. Runs `install`, when you give one.
5. Checks the copy: each listed contract has the source's code hash, and each call sample returns the same result as
   on the source.
6. Stops the fork.

USDC is a proxy, and both the proxy and the implementation it delegates to are copied, because the samples read
both.

The copy holds only what the samples read. Another call can read a slot the samples never touched, and that slot
is zero on the copy: `symbol()` returns an empty string here, because no sample read it. Add a sample for every
path your tests use.

## Find samples on the fork

`samples` can be a function. It gets a viem client of the fork, to look up what to sample:

```ts
// test/dynamic.ts
import { defineDevnet, ethereum } from "devnet"
import { capture } from "devnet/modules/capture"
import { encodeFunctionData, erc20Abi } from "viem"

const usdc = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"

export const Dynamic = defineDevnet({
  chains: { l1: ethereum({ chainId: 1 }) },
  modules: [
    capture({
      chains: ["l1"],
      fork: { url: process.env.ETH_RPC!, blockNumber: 21_000_000n },
      samples: async ({ client }) => {
        const block = await client.request({ method: "eth_getBlockByNumber", params: ["latest", false] })
        return [
          { label: "supply", to: usdc, data: encodeFunctionData({ abi: erc20Abi, functionName: "totalSupply" }) },
          {
            label: "miner balance",
            to: usdc,
            data: encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [block!.miner] })
          }
        ]
      }
    })
  ]
})
```

A sample can also be a past transaction, `{ label, transaction: hash }`, whose prestate is copied. A transaction
sample is not re-run during verification.

## Capture what your own code reads

Listing every call your SDK makes is brittle: a new read in the SDK reads a slot the copy lacks. `reads` runs a
script against the fork instead. Every `eth_call` its client sends becomes a sample, labelled `read <n>`, so the copy
holds every slot those calls touched, and each call is verified on the copy like a sample:

```ts
// test/reads.ts
import { defineDevnet, ethereum } from "devnet"
import { capture } from "devnet/modules/capture"
import { normalize } from "viem/ens"

export const Names = defineDevnet({
  chains: { l1: ethereum({ chainId: 1 }) },
  modules: [
    capture({
      chains: ["l1"],
      fork: { url: process.env.ETH_RPC!, blockNumber: 21_000_000n },
      reads: async ({ client }) => {
        for (const name of ["vitalik.eth", "nick.eth"]) {
          await client.getEnsAddress({ name: normalize(name) })
          await client.getEnsText({ name: normalize(name), key: "avatar" })
        }
      },
      ccipRead: true
    })
  ]
})
```

The script also gets `transport`, to build a client of your own on it, such as an SDK's, and `ccipRead`, the option
that records that client's gateway answers. A call with a state override, or without `to`, is not a sample. Reads
of `eth_getStorageAt` and `eth_getCode` copy what they read.

### Replay CCIP-Read answers

With `ccipRead: true`, the gateway answers of the script's CCIP-Read (ERC-3668) lookups are stored with the capture,
in `l1.capture.gateways`, keyed by gateway URL, sender and calldata. The chain's own clients (`l1.client`, `l1.use`)
answer those lookups themselves, so the tests never reach the gateways. A lookup with no recorded answer fails with
a `DevnetError` whose reason is `GatewayUnrecorded`, naming its URLs, sender and calldata, and sends nothing.
`ccipRead: { network: true }` lets such lookups reach their gateways instead. For a client of your own, pass the
capture's `ccipRead`:

```ts
// test/replay.ts
import { createDevnet } from "devnet"
import { createPublicClient, http } from "viem"
import { normalize } from "viem/ens"

import { Names } from "./reads.ts"

await using devnet = await createDevnet(Names)
const client = createPublicClient({ transport: http(devnet.l1.rpcUrl), ccipRead: devnet.l1.capture.ccipRead })

await client.getEnsAddress({ name: normalize("nick.eth") })
```

The gateway URLs live in the captured contracts, so no local gateway route could serve them unless the client
rewrote them: the replay is the client's `ccipRead.request`.

Some gateways answer by calldata alone. A DNSSEC oracle answers a name and type, whichever resolver forwarded the
query, so a lookup recorded through the Universal Resolver can be asked again by the DNS resolver behind it. List
those gateways, by the URL the contract names, in `anySender`:

```ts
// test/dns.ts
import { capture } from "devnet/modules/capture"
import { normalize } from "viem/ens"

export const dns = capture({
  chains: ["l1"],
  fork: { url: process.env.ETH_RPC!, blockNumber: 21_000_000n },
  reads: ({ client }) => client.getEnsAddress({ name: normalize("ens.domains") }),
  ccipRead: { anySender: ["https://dnssec-oracle.ens.domains/"] }
})
```

The replay fails closed on the chain's own clients too. If the chain also serves gateways of its own, from another
module, set `network: true`. Inside viem's local batch gateway, which the Universal Resolver uses, a failed lookup
becomes that query's failure, and the `GatewayUnrecorded` message is its error string.

## Change the copy with install

`install` runs after the copy and before verification, with the setup context, to add mocks, fund accounts or
overlay feeds. It returns an Effect:

```ts
// test/installed.ts
import { defineDevnet, ethereum } from "devnet"
import { capture } from "devnet/modules/capture"
import { Effect } from "effect"
import { encodeFunctionData, erc20Abi, parseEther } from "viem"

const usdc = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
const treasury = "0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af"

export const Installed = defineDevnet({
  chains: { l1: ethereum({ chainId: 1 }) },
  modules: [
    capture({
      chains: ["l1"],
      fork: { url: process.env.ETH_RPC!, blockNumber: 21_000_000n },
      samples: [{
        label: "supply",
        to: usdc,
        data: encodeFunctionData({ abi: erc20Abi, functionName: "totalSupply" })
      }],
      install: (ctx) => Effect.asVoid(ctx.send({ to: treasury, value: parseEther("10") }))
    })
  ]
})
```

The text of `install` is part of the cache key, so editing it captures again.

## Reuse the cache

A capture is a cached [layer](../../08_modules/01_modules/index.md) of the chain's state. Its key holds the pinned block,
the samples, the contracts, the exclusions and the text of `install` and of a samples function. It never holds
the URL or the headers.

So a later start loads the cached layer and never forks. Changing the block or a sample captures again. Changing
the URL, for example rotating the key, does not.

Two captures in one devnet need distinct `name`s: `capture({ name: "lending", chains: ["l1"], … })`.

## Capture from the command line

`devnet capture` runs every capture module of a config file and caches the result:

```sh
pnpm exec devnet capture --load-env .env.capture
```

```text
module   chain  key           status
capture  l1     3908c28122bf  captured
```

`--load-env` loads an env file before the config is read, so `process.env.ETH_RPC` is set. A second run prints
`cached` and makes no RPC call.

A capture whose state does not start at the fork block's time is kept, with a warning that says how to align it:

```text
devnet: warning: the captured state of l1 starts at 1767225600, but the fork block 21000000 is at 1729…: start the chain at the fork block's time, with anvil: { chain: { genesisTimestamp: 1729…n } }
```

The state's head is counted back to the chain's first block at the chain's interval, so blocks that `install` or
another module mined do not count. Chains with `timestampInterval: "wall-clock"`, or that start from a fork, a
genesis file or a state, are not checked. A chain started from the captured state keeps the state's time:
`genesisTimestamp` does not apply to it.

| Flag            | Effect                                                                         |
| --------------- | ------------------------------------------------------------------------------ |
| `--load-env`    | An env file to load before the config, for fork RPC URLs                       |
| `--verify-only` | Checks the cached captures without any RPC; fails when one is missing or stale |
| `--refresh`     | Captures again even when a valid capture is cached                             |
| `--out`         | The cache directory: `$DEVNET_CACHE_DIR/modules`, else `.devnet/cache`         |
| `--export`      | The config file's export holding the declaration, `default` by default         |
| `--json`        | Prints JSON instead of the table                                               |

`--verify-only` needs no URL, since the cache key never includes it:

```text
capture --verify-only: capture cached and valid
```

## Refresh captures in CI

Capture in a job that has the RPC secret, and save the cache. Jobs without the secret, such as pull requests
from forks, restore the cache and verify it:

```yaml
# .github/workflows/test.yml
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: pnpm }
      - uses: foundry-rs/foundry-toolchain@v1
        with: { version: v1.10.1 }
      - run: pnpm install --frozen-lockfile
      - uses: actions/cache@v4
        with:
          path: .devnet/cache
          key: devnet-${{ hashFiles('devnet.config.ts', 'pnpm-lock.yaml') }}
      - if: github.event_name == 'push'
        run: pnpm exec devnet capture
        env:
          ETH_RPC: ${{ secrets.ETH_RPC }}
      - run: pnpm exec devnet capture --verify-only
      - run: pnpm test
        env:
          DEVNET_CACHE: frozen
```

`DEVNET_CACHE=frozen` makes a missing or stale layer fail instead of capturing during the tests. See [Check and build state in CI](../../09_running/03_check-and-build-state-in-ci/index.md) for caching every module's state.

> [!CAUTION]
> **Treat the fork URL as a secret, because it usually contains an API key.** devnet keeps the URL and headers
> redacted: errors show only the host (`fork RPC at eth-mainnet.g.alchemy.com is unreachable`), and logs and cache keys
> never contain them, and anvil forks through a loopback proxy, so the URL is not on its command line either. Keep `.env`
> files out of Git and pass the URL from CI secrets.

## Configuration options

| Option      | Default     | Effect                                                                                                                |
| ----------- | ----------- | --------------------------------------------------------------------------------------------------------------------- |
| `fork`      | required    | `{ url, blockNumber, headers }`; the URL and headers stay redacted                                                    |
| `samples`   | none        | Calls or transactions whose prestate is copied, or a function of the fork                                             |
| `reads`     | none        | A script run on the fork; every call it makes is a sample                                                             |
| `ccipRead`  | `false`     | Store the script's gateway answers and replay them on the chain's clients; `{ anySender, network }` sets the matching |
| `contracts` | none        | Contracts that must exist with the source's code; labelled outputs                                                    |
| `exclude`   | none        | Accounts, or some of their slots, to leave out of the copy                                                            |
| `copy`      | nonces only | `{ balances: true }` copies balances; `{ nonces: false }` skips nonces                                                |
| `verify`    | `"samples"` | `"code"` checks the contracts' code only                                                                              |
| `install`   | none        | An Effect run after the copy, with the setup context                                                                  |
| `name`      | `"capture"` | The module's name, distinct for each capture                                                                          |

From Effect, [`runCapture`](../../../reference/modules/capture.md#runcapture) captures into a running chain without
a module, for tools that write the result as a state file.

## Common errors

### `CaptureMismatch`

Startup fails with `ModuleFailed`, caused by `CaptureMismatch`: `sample "supply" gives … on the capture, … on
its source`. The sample read state the copy lacks, or its result depends on time, such as a staleness check or a
TWAP. Exclude the time-dependent sample, or pass `verify: "code"`.

### `CodeMismatch`

A listed contract's code on the copy differs from the source's. `install` or another module wrote other code at
that address.

### `DeployFailed` naming a contract

A listed contract has no code after copying: no sample touched it. Add a sample that calls it.

### `fork RPC at … is unreachable`

The capture could not start its fork: the variable is unset, the key is wrong, or the provider has no state at
the block. A capture already cached never needs the URL; run `devnet capture --verify-only` to check.

## Related guides

- [Use canonical contracts](../02_use-canonical-contracts/index.md)
- [Add tokens and price feeds](../../04_accounts/03_add-tokens-and-price-feeds/index.md)
- [Check and build state in CI](../../09_running/03_check-and-build-state-in-ci/index.md)
- [Modules](../../08_modules/01_modules/index.md)
