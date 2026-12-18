# devnet

[![npm](https://img.shields.io/npm/v/devnet)](https://www.npmjs.com/package/devnet)
[![CI](https://github.com/envoy1084/devnet/actions/workflows/ci.yml/badge.svg)](https://github.com/envoy1084/devnet/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](./LICENSE)

Local blockchain environments for [viem](https://viem.sh). Declare your chains once, start them on
[anvil](https://getfoundry.sh) in milliseconds, and test against them in Vitest, `@effect/vitest` and Playwright with
every test isolated.

```ts
import { createDevnet, defineDevnet, ethereum, opStack } from "devnet"
import { parseEther } from "viem"

const config = defineDevnet({ chains: { l1: ethereum(), op: opStack({ parent: "l1" }) } })

await using devnet = await createDevnet(config)
const [alice] = devnet.accounts

await devnet.op.send({ account: alice!, to: "0x000000000000000000000000000000000000bEEF", value: parseEther("1") })
await devnet.clock.advance("1 day") // every chain moves together
```

> [!NOTE]
> **devnet is pre-1.0.** APIs marked `unstable` or `experimental` in the [reference](./ai-docs/reference/README.md) can
> change in a minor release.

## Features

- **Several chains, one declaration.** Ethereum, OP Stack, Base, Tempo, Monad, Celo and presets for real chains, each
  with a plain viem client.
- **Isolated tests.** Every test runs between a snapshot and a revert of the whole devnet, with a funded account of its
  own. Each test worker gets its own devnet.
- **One clock.** Chain time moves only when you move it, on every chain at once.
- **Modules.** Mock tokens and price feeds, canonical contracts, contract state captured from a live chain, and your own
  setup code, cached between runs.
- **Account abstraction.** EntryPoints 0.6 to 0.9, smart accounts, an in-process ERC-4337 bundler, a mock paymaster, or
  Alto and Rundler.
- **Cross-chain messages.** A relayer for OP Stack deposits and withdrawals, Superchain interop and Arbitrum.
- **A CLI.** `devnet up` runs a devnet next to your app's dev server and writes its RPC URLs to a `.env` file.
- **Two APIs.** Promises at the package root, and [Effect](https://effect.website) services and layers under
  `devnet/effect`.

## Get started

```sh
pnpm add -D devnet viem
foundryup --install v1.10.1
pnpm exec devnet doctor
```

devnet needs Node 22.19 or later and anvil 1.10.1. Then follow the [Quickstart](./ai-docs/src/01_devnet/02_quickstart/index.md):
from an empty folder to a devnet and a passing Vitest test.

## Use it with your agent

The npm package includes the [devnet guide](./LLMS.md) as both
`AGENTS.md` and `CLAUDE.md`. Ask your agent to read `node_modules/devnet/AGENTS.md` in the workspace
that uses devnet. The examples, API reference and TypeScript source are available locally.

You can also install the skill to help your agent set up devnet or migrate an existing suite.

```sh
npx skills add envoy1084/devnet
```

Or point your agent at [`skills/devnet/SKILL.md`](./skills/devnet/SKILL.md).

## Documentation

| Section                                                                   | For                                                      |
| ------------------------------------------------------------------------- | -------------------------------------------------------- |
| [Getting started](./ai-docs/src/01_devnet/01_installation/index.md)       | Installation, the quickstart and how devnet works        |
| [Testing](./ai-docs/src/02_testing/LLMS.md)                               | Migration, isolation and runner configuration            |
| [Guides](./LLMS.md#guides)                                                | Testing, chains, contracts, account abstraction, the CLI |
| [API reference](./ai-docs/reference/README.md)                            | Every export, generated from the source                  |
| [Troubleshooting](./ai-docs/src/10_debugging/03_troubleshooting/index.md) | Common errors and symptoms, with their fixes             |

## Examples

Each example is a standalone project that CI runs.

| Example                                               | Shows                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------ |
| [viem-script](./examples/viem-script)                 | A Node script that starts a chain and deploys a contract     |
| [vitest](./examples/vitest)                           | A Vitest suite with a devnet per worker and isolated tests   |
| [effect-vitest](./examples/effect-vitest)             | The same suite with `@effect/vitest` and layers              |
| [playwright](./examples/playwright)                   | A wagmi dApp tested with an injected EIP-6963 test wallet    |
| [account-abstraction](./examples/account-abstraction) | User operations through the dev bundler and a mock paymaster |
| [cross-chain](./examples/cross-chain)                 | An L1 to OP Stack deposit carried by the relayer             |
| [custom-module](./examples/custom-module)             | A setup module that deploys once and caches the chain state  |
| [devnet-up](./examples/devnet-up)                     | `devnet up` next to an app that reads its `.env`             |

## Repository

| Path                                   | Holds                                                         |
| -------------------------------------- | ------------------------------------------------------------- |
| [`packages/devnet`](./packages/devnet) | The published package ([README](./packages/devnet/README.md)) |
| [`ai-docs`](./ai-docs)                 | Guides, concepts and the generated API reference              |
| [`examples`](./examples)               | Example projects                                              |
| [`scripts`](./scripts)                 | Repository tooling, one CLI: `node scripts/bin.ts <command>`  |

## Development

Development needs Node 26 (`.node-version`), pnpm 12 and anvil 1.10.1.

```sh
pnpm install
pnpm check
```

`pnpm check` runs everything CI runs: formatting, lint, type checks, every test stage, the docs checks and the build.
[AGENTS.md](./AGENTS.md) lists the narrower commands. See [CONTRIBUTING.md](./CONTRIBUTING.md) for the workflow and
[SECURITY.md](./SECURITY.md) to report a vulnerability.

## License

[Apache-2.0](./LICENSE). Contract bytecode devnet ships keeps its own license: see
[THIRD_PARTY_NOTICES.md](./packages/devnet/THIRD_PARTY_NOTICES.md).
