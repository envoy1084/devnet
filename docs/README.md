# devnet docs

devnet runs local blockchains for [viem](https://viem.sh). You declare your chains and modules once, devnet starts
them on [anvil](https://getfoundry.sh) 1.10.1, and you get plain viem clients for scripts, tests and dApps. Tests stay
isolated: every test starts from the same snapshot, on one clock shared by every chain.

devnet is for TypeScript developers who test contracts, dApps, account abstraction or cross-chain flows against local
chains, with Vitest, `@effect/vitest`, Playwright or a script.

## Start here

- [Installation](getting-started/installation.md): Node, anvil 1.10.1, the package and its peers.
- [Quickstart](getting-started/quickstart.md): from an empty folder to a devnet and a passing Vitest test.
- [How devnet works](getting-started/how-devnet-works.md): declarations, handles, modules, snapshots and slots.

## Concepts

- [Declarations and chains](concepts/declarations-and-chains.md): families, hardforks, presets, sources and chain ids.
- [Isolation and snapshots](concepts/isolation-and-snapshots.md): what a revert restores, and what it does not.
- [The devnet clock](concepts/the-devnet-clock.md): one chain time for every chain, moved only by you.
- [Accounts and funding](concepts/accounts-and-funding.md): dev accounts, a key per test, balances without
  transactions.
- [Modules](concepts/modules.md): setup modules, process modules and the module cache.
- [Effect and Promise APIs](concepts/effect-and-promise-apis.md): two APIs over one core, and when to use which.
- [Errors](concepts/errors.md): `DevnetError`, its tagged reasons, and how to catch them.

## Guides

### Testing

- [Test with Vitest](guides/testing/test-with-vitest.md): one devnet per worker, every test isolated.
- [Test with @effect/vitest](guides/testing/test-with-effect-vitest.md): the same, as layers.
- [Test a dApp with Playwright](guides/testing/test-a-dapp-with-playwright.md): an injected test wallet and RPC routing.
- [Keep parallel tests reliable](guides/testing/keep-parallel-tests-reliable.md): slots, budgets and flaky tests.

### Chains and state

- [Declare chains](guides/chains-and-state/declare-chains.md): an L1, OP Stack L2s and anvil options.
- [Fork a live chain](guides/chains-and-state/fork-a-live-chain.md): pinned blocks, secret URLs and caching.
- [Use OP Stack chains and presets](guides/chains-and-state/use-op-stack-and-presets.md): Unichain, Base, Linea and
  more.
- [Use Tempo](guides/chains-and-state/use-tempo.md): fee tokens, sponsors and Tempo transactions.
- [Save and load chain state](guides/chains-and-state/save-and-load-chain-state.md): state files and genesis files.
- [Move chain time](guides/chains-and-state/move-chain-time.md): deadlines, vesting and stale prices.

### Contracts

- [Deploy contracts from artifacts](guides/contracts/deploy-contracts-from-artifacts.md): Foundry and Hardhat
  artifacts, libraries and CREATE2.
- [Debug reverts and traces](guides/contracts/debug-reverts-and-traces.md): decoded reverts and call trees.
- [Assert on chain results](guides/contracts/assert-on-chain-results.md): reverts, events and balance changes.

### Tokens and funding

- [Fund accounts and tokens](guides/tokens-and-funding/fund-accounts-and-tokens.md): ether and ERC-20 balances
  without transactions.
- [Add tokens and price feeds](guides/tokens-and-funding/add-tokens-and-price-feeds.md): mock ERC-20s and Chainlink
  feeds.
- [Use canonical contracts](guides/tokens-and-funding/use-canonical-contracts.md): Multicall3, Permit2, WETH and the
  CREATE2 deployer.
- [Capture real contract state](guides/tokens-and-funding/capture-real-contract-state.md): real contracts without a
  fork at test time.

### Account abstraction

- [Send user operations](guides/account-abstraction/send-user-operations.md): ERC-4337 accounts on the dev bundler.
- [Sponsor gas with the paymaster](guides/account-abstraction/sponsor-gas-with-the-paymaster.md): policies and ERC-20
  gas.
- [Validate user operations with ERC-7562](guides/account-abstraction/validate-user-operations-with-erc-7562.md): what
  a public mempool would refuse.
- [Use Alto or Rundler](guides/account-abstraction/use-alto-or-rundler.md): a production bundler next to your chain.
- [Run a standalone bundler](guides/account-abstraction/run-a-standalone-bundler.md): the dev bundler for any anvil.

### Cross-chain messaging

- [Relay OP Stack deposits and withdrawals](guides/cross-chain/relay-op-stack-deposits-and-withdrawals.md): viem's OP
  Stack actions, unchanged.
- [Relay Superchain interop messages](guides/cross-chain/relay-superchain-interop-messages.md): messages between L2s.
- [Relay Arbitrum messages](guides/cross-chain/relay-arbitrum-messages.md): retryables and L2-to-L1 messages on Nitro.

### Modules

- [Write a setup module](guides/modules/write-a-setup-module.md): chain state prepared by code, cached.
- [Write a process module](guides/modules/write-a-process-module.md): a process that runs next to your chains.
- [Cache module state](guides/modules/cache-module-state.md): `devnet state build`, CI and stale layers.

### Docker

- [Run chains and services in Docker](guides/docker/run-chains-and-services-in-docker.md): containers, stacks and
  compose projects.

### Command line

- [Run a devnet for your app](guides/command-line/run-a-devnet-for-your-app.md): `devnet up`, its manifest and
  `.env`.
- [Check and build state in CI](guides/command-line/check-and-build-state-in-ci.md): `devnet state build --check`.
- [Check your machine](guides/command-line/check-your-machine.md): `devnet doctor` and `devnet sweep`.

### Troubleshooting

- [Troubleshooting](troubleshooting.md): errors by reason, with causes and fixes.

## API reference

The [API reference](reference/README.md) is generated from the source. It lists every export of `devnet`,
`devnet/effect`, `devnet/viem`, `devnet/vitest`, `devnet/playwright`, `devnet/modules/*` and the other entry points.

## Examples

Each example is a small project you can copy:

- [examples/viem-script](../examples/viem-script): a script that starts a devnet and uses its viem client.
- [examples/vitest](../examples/vitest): a Vitest suite with the devnet plugin.
- [examples/effect-vitest](../examples/effect-vitest): the same suite with `@effect/vitest`.
- [examples/account-abstraction](../examples/account-abstraction): user operations with the dev bundler and paymaster.
- [examples/cross-chain](../examples/cross-chain): OP Stack deposits and withdrawals through the relayer.
- [examples/playwright](../examples/playwright): a dApp tested with the injected wallet.
- [examples/devnet-up](../examples/devnet-up): `devnet up` serving an app in development.
- [examples/custom-module](../examples/custom-module): a setup module of your own.
