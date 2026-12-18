# devnet

Local blockchain environments for [viem](https://viem.sh): declare your chains once, start them in milliseconds, and
test against them in Vitest and Playwright without flaky shared state.

```ts
import { createDevnet, defineDevnet, ethereum, opStack } from "devnet"
import { parseEther } from "viem"

const config = defineDevnet({ chains: { l1: ethereum(), op: opStack({ parent: "l1" }) } })

await using devnet = await createDevnet(config)
const [alice] = devnet.accounts

await devnet.op.send({ account: alice!, to: "0x000000000000000000000000000000000000bEEF", value: parseEther("1") })
await devnet.clock.advance("1 day") // every chain moves together
console.log(await devnet.op.client.getBalance({ address: "0x000000000000000000000000000000000000bEEF" }))
// => 1000000000000000000n
```

> [!NOTE]
> **devnet is pre-1.0.** APIs marked `unstable` or `experimental` in the
> [reference](https://github.com/envoy1084/devnet/blob/main/ai-docs/reference/README.md) can change in a minor release.

## What you get

- **Several chains in one declaration.** Ethereum, OP Stack, Base, Tempo, Monad, Celo and presets for real chains,
  started together on [anvil](https://getfoundry.sh) 1.10.1, with plain viem clients for each.
- **Tests that never share state.** Every test runs between a snapshot and a revert of the whole devnet, with an
  account of its own. Workers get a devnet each, prewarmed before they start.
- **One clock.** Chain time moves only when you move it, on every chain at once, so deadlines and vesting are
  deterministic.
- **Modules.** Mock tokens and price feeds, canonical contracts (WETH, Permit2, Multicall3), contract state captured
  from a live chain, and your own setup code, cached between runs.
- **Account abstraction.** EntryPoints 0.6 to 0.9, smart accounts, an in-process ERC-4337 bundler with optional
  ERC-7562 validation, a mock paymaster, or Alto and Rundler.
- **Cross-chain messages.** A relayer for OP Stack deposits and withdrawals, Superchain interop and Arbitrum.
- **Test runners and apps.** Vitest and `@effect/vitest` fixtures, Playwright fixtures with an injected EIP-6963
  wallet, and `devnet up` for your app's dev server.
- **Two APIs.** Promises at the package root, and [Effect](https://effect.website) services and layers under
  `devnet/effect`.

## Install

```sh
pnpm add -D devnet viem
foundryup --install v1.10.1
npx devnet doctor
```

devnet needs Node 22.19 or later (the examples use `await using`, which needs Node 24) and anvil 1.10.1. `viem` is
its one required peer; Effect comes with devnet, so the Promise API needs nothing else. Effect users install `effect`
themselves within `^4.2.0`, so both share one copy. `vitest`, `@effect/vitest`, `@playwright/test` and
`permissionless` are optional peers for the features that use them, and Alto needs `@pimlico/alto` installed next to
devnet. See [Installation](https://github.com/envoy1084/devnet/blob/main/ai-docs/src/01_devnet/01_installation/index.md).

## Test with Vitest

```ts
// vitest.config.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({ plugins: [devnet({ config: "./test/devnet.ts" })] })
```

```ts
// test/devnet.ts
import { defineDevnet, ethereum } from "devnet"

export default defineDevnet({ chains: { l1: ethereum() } })
```

```ts
// test/transfer.test.ts
import { devnetTest } from "devnet/vitest"
import { parseEther } from "viem"
import { expect } from "vitest"

import config from "./devnet.ts"

const test = devnetTest(config)

test("sends ether", async ({ l1, account }) => {
  await l1.send({ account, to: "0x000000000000000000000000000000000000bEEF", value: parseEther("1") })
  expect(await l1.client.getBalance({ address: "0x000000000000000000000000000000000000bEEF" })).toBe(parseEther("1"))
})
```

Each Vitest worker attaches to its own devnet, and the test above starts from the same state however many times it
runs. See [Test with Vitest](https://github.com/envoy1084/devnet/blob/main/ai-docs/src/02_testing/02_test-with-vitest/index.md).

## Use it with your agent

The npm package includes the [devnet guide](https://github.com/envoy1084/devnet/blob/main/LLMS.md) as both
`AGENTS.md` and `CLAUDE.md`. Ask your agent to read `node_modules/devnet/AGENTS.md` in the workspace
that uses devnet. The examples, API reference and TypeScript source are available locally.

You can also install the skill to help your agent set up devnet or migrate an existing suite.

```sh
npx skills add envoy1084/devnet
```

Or point your agent at [`skills/devnet/SKILL.md`](https://github.com/envoy1084/devnet/blob/main/skills/devnet/SKILL.md).

## Entry points

| Import              | What it holds                                                                   |
| ------------------- | ------------------------------------------------------------------------------- |
| `devnet`            | The Promise API: `defineDevnet`, `createDevnet`, `attachDevnet`, chain families |
| `devnet/effect`     | The Effect API: every module as a namespace (`Devnet`, `Chain`, `Snapshot`, …)  |
| `devnet/viem`       | devnet's viem actions, transport and decoders, without Effect                   |
| `devnet/vitest`     | Vitest fixtures (`devnetTest`), the plugin under `devnet/vitest/plugin`         |
| `devnet/playwright` | Playwright global setup, fixtures and the injected test wallet                  |
| `devnet/modules/*`  | `aa`, `tokens`, `feeds`, `canonical`, `capture`, `relayer`                      |
| `devnet/assert`     | Assertions on reverts, balances, events and user operations                     |
| `devnet/artifacts`  | Foundry and Hardhat artifact loaders                                            |
| `devnet/bundler`    | A standalone dev bundler for any anvil                                          |
| `devnet/docker`     | Containers, stacks and Docker-backed chains                                     |
| `devnet` (bin)      | The CLI: `up`, `state build`, `capture`, `bundler`, `doctor`, `sweep`           |

## Run a devnet for your app

```sh
npx devnet up
```

`devnet up` starts the devnet in `devnet.config.ts`, writes `.devnet/manifest.json` and `.devnet/.env` (RPC URLs,
chain ids, dev accounts, module addresses) once it is ready, and removes both on Ctrl-C. The CLI also builds and checks
cached chain state for CI, runs a standalone bundler, checks your machine and cleans up after crashed runs. See
[the command line guides](https://github.com/envoy1084/devnet/blob/main/ai-docs/src/09_running/01_run-a-devnet-for-your-app/index.md).

## Documentation

- [Quickstart](https://github.com/envoy1084/devnet/blob/main/ai-docs/src/01_devnet/02_quickstart/index.md) shows how to test the expiry of an oracle price.
- [How devnet works](https://github.com/envoy1084/devnet/blob/main/ai-docs/src/01_devnet/03_how-devnet-works/index.md)
- [Guides](https://github.com/envoy1084/devnet/blob/main/LLMS.md): testing, chains and state, contracts, tokens,
  account abstraction, cross-chain messaging, modules, Docker and the command line.
- [API reference](https://github.com/envoy1084/devnet/blob/main/ai-docs/reference/README.md), generated from the source.
- [Examples](https://github.com/envoy1084/devnet/tree/main/examples) that CI runs.

## License

Apache-2.0. Contract bytecode devnet ships (EntryPoints, accounts, Permit2 and others) keeps its own license: see
[THIRD_PARTY_NOTICES.md](https://github.com/envoy1084/devnet/blob/main/packages/devnet/THIRD_PARTY_NOTICES.md).
