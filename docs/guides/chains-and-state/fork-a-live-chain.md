# Fork a live chain

This guide starts a local chain from a live chain's state at a pinned block, keeps the RPC URL out of logs and errors,
and handles a fork that cannot start.

## Prerequisites

- A devnet declaration. See [Declare chains](declare-chains.md).
- An RPC URL for the chain you fork, in an environment variable such as `ETH_RPC`. A block that is not recent
  needs an archive node.
- anvil 1.10.1.

## Fork at a pinned block

Give the chain a `fork` source with the RPC URL and the block to fork at:

```ts
// devnet.config.ts
import { defineDevnet, ethereum, fork } from "devnet"

const url = process.env.ETH_RPC
if (url === undefined) throw new Error("set ETH_RPC to an Ethereum mainnet RPC URL")

export default defineDevnet({
  chains: {
    mainnet: ethereum({ source: fork({ url, blockNumber: 21_000_000n }) })
  }
})
```

Read the forked state as on the live chain:

```ts
// usdc.ts
import { createDevnet } from "devnet"
import { erc20Abi } from "viem"
import config from "./devnet.config.ts"

const usdc = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"

await using devnet = await createDevnet(config)
const { mainnet } = devnet

console.log(mainnet.chainId, mainnet.hardfork, await mainnet.client.getBlockNumber())
console.log(await mainnet.client.readContract({ address: usdc, abi: erc20Abi, functionName: "totalSupply" }))
```

Output:

```text
1 ethereum:bpo2 21000000n
25822595541206649n
```

[`fork`](../../reference/devnet.md#fork) starts anvil with the upstream's state at block 21,000,000. anvil fetches
accounts and storage from the RPC on first use and keeps them in memory, so nothing you send reaches the live chain.

The fork keeps the upstream's chain id, 1. A `chainId` on the chain overrides it.

The fork runs the chain's declared hardfork, `"mainnet"` by default, not the one the live chain ran at that block. Set
`hardfork: "cancun"` to replay block 21,000,000 under its own rules.

New blocks continue from the forked block's timestamp, 12 seconds apart on Ethereum. See
[Move chain time](move-chain-time.md).

## Pin the block

Always pass `blockNumber`. A fork without it starts at the upstream's latest block, so every run sees different state.

> [!WARNING]
> **A fork without a pinned `blockNumber` is never cached.** Its setup modules run again on every start, because the
> upstream keeps moving. A fork pinned by `transactionHash` is not cached either.

A pinned fork is cached by chain id and block, never by URL, so changing providers or keys keeps the cache. See
[Cache module state](../modules/cache-module-state.md).

To fork right after a transaction was applied, pass its hash instead of a block:

```ts
// devnet.tx.ts
import { defineDevnet, ethereum, fork } from "devnet"

const url = process.env.ETH_RPC
if (url === undefined) throw new Error("set ETH_RPC to an Ethereum mainnet RPC URL")

export default defineDevnet({
  chains: {
    mainnet: ethereum({
      source: fork({ url, transactionHash: "0x5c504ed432cb51138bcf09aa5e8a410dd4a1e204ef84bfed1be16dfba1b22060" })
    })
  }
})
```

## Keep the RPC URL secret

Fork URLs and header values become `Redacted` as soon as `fork` receives them, and devnet keeps them out of what it
prints:

- Errors name only the host, such as `fork RPC at eth-mainnet.g.alchemy.com is unreachable`.
- anvil's log lines have the URL's path segments, query values and header values replaced by `<redacted>`.
- The manifest that workers and `devnet up` read holds no fork URL.

Put a key that belongs in a header under `headers`:

```ts
// devnet.headers.ts
import { defineDevnet, ethereum, fork } from "devnet"

const url = process.env.ETH_RPC
const token = process.env.ETH_RPC_TOKEN
if (url === undefined || token === undefined) throw new Error("set ETH_RPC and ETH_RPC_TOKEN")

export default defineDevnet({
  chains: {
    mainnet: ethereum({
      source: fork({ url, headers: { Authorization: `Bearer ${token}` }, blockNumber: 21_000_000n })
    })
  }
})
```

> [!CAUTION]
> **Treat a fork URL as a secret: it usually holds an API key.** devnet keeps it out of logs, errors and cache keys, and
> a local anvil forks through a loopback proxy that holds the URL and headers, so they never reach anvil's command
> line. A chain on a container backend gets the URL in its container's command (`docker inspect` shows it). Keep the
> key in the environment and never commit it.

## Options

`fork` takes anvil's fork options:

| Option            | What it does                                                                                          |
| ----------------- | ----------------------------------------------------------------------------------------------------- |
| `url`             | The RPC URL, or several used round-robin. anvil reads the chain id from the first                     |
| `blockNumber`     | The block to fork at                                                                                  |
| `transactionHash` | Fork after this transaction, instead of at a block                                                    |
| `chainId`         | Start offline from anvil's local cache; needs `blockNumber`                                           |
| `headers`         | Headers sent with every upstream request                                                              |
| `timeout`         | Per upstream request, in `Millis`                                                                     |
| `retries`         | Retries per upstream request                                                                          |
| `retryBackoff`    | Wait between retries, in `Millis`                                                                     |
| `rateLimit`       | Compute units per second, or `"disabled"`                                                             |
| `state`           | A state file loaded on top of the fork. See [Save and load chain state](save-and-load-chain-state.md) |

`noStorageCaching`, `stateByNumber`, `noNodeInfo` and `noBal` map to anvil's flags of the same names. The
[`Source.fork`](../../reference/effect/Source.md#fork) reference lists them all.

## Troubleshooting

### `ForkUnavailable`

anvil could not reach the RPC: the URL is wrong, the host is down, or the network blocks it. The message names only
the host, such as `[mainnet] fork RPC at 127.0.0.1:9 is unreachable`. Check the URL with `curl` and a plain
`eth_chainId` request.

### `ProcessCrashed` with `failed to create genesis`

The RPC refused a request for old state, usually because it is not an archive node. The output in
`error.reason.outputTail` quotes the provider's answer. Use an archive RPC, or fork a recent block.

### `StartupTimeout` on a fork

A fork waits up to 90 seconds for anvil, longer than a fresh chain, because anvil fetches the forked block first. A
slow or rate-limited RPC can still exceed it. Use a faster RPC, or raise
[`Anvil.ForkStartupTimeout`](../../reference/effect/Anvil.md#forkstartuptimeout) in Effect.

### The fork is slow on every run

Each run fetches state from the RPC again when the fork is not cached. Pin `blockNumber`. See
[Troubleshooting](../../troubleshooting.md) for slow first runs.

## Next steps

- [Use OP Stack and presets](use-op-stack-and-presets.md) to fork Arbitrum and other real chains
- [Save and load chain state](save-and-load-chain-state.md)
- [Cache module state](../modules/cache-module-state.md)
