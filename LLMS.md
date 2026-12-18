# devnet documentation

Use devnet to run TypeScript integration tests against local chains. Your application can use the same viem
clients and contract ABIs that it uses in production.

When working in a project that depends on devnet, use the guides and source in the installed package.
The links below are relative to this file. You can also search the package's `src/` directory for an
implementation or look up a public import in the [API reference](./ai-docs/reference/README.md).

## Writing tests with devnet

Use `defineDevnet` to describe the chains and modules your application uses. Import the declaration from the
test runner and from your tests. The runner starts the processes, so importing the declaration has no side effects.

For a standalone script, use `createDevnet` with `await using`. When the scope ends, devnet stops the processes
it started. The examples that use `await using` require Node 24 or later.

## Guides

- **[Getting started with devnet](./ai-docs/src/01_devnet/LLMS.md)** Installing devnet and writing your first integration test.
- **[Testing applications](./ai-docs/src/02_testing/LLMS.md)** Migrating a suite, using Vitest, Effect and Playwright, and debugging parallel runs.
- **[Working with chains](./ai-docs/src/03_chains/LLMS.md)** Selecting a chain, forking a network, saving state and controlling block timestamps.
- **[Accounts and tokens](./ai-docs/src/04_accounts/LLMS.md)** Preparing balances, managing allowances and working with price feeds.
- **[Interacting with contracts](./ai-docs/src/05_contracts/LLMS.md)** Deploying artifacts, asserting on calls and understanding a revert.
- **[Account abstraction](./ai-docs/src/06_account-abstraction/LLMS.md)** Use the dev bundler for integration tests. Check sponsorship and ERC-7562 validation, or compare Alto and Rundler.
- **[Cross-chain messaging](./ai-docs/src/07_cross-chain/LLMS.md)** Relaying OP Stack deposits and withdrawals, Superchain interop and Arbitrum messages.
- **[Extending a devnet](./ai-docs/src/08_modules/LLMS.md)** Sharing a deployment, starting a service and caching module state.
- **[Running a devnet](./ai-docs/src/09_running/LLMS.md)** Connecting an app, running services in Docker and checking state in CI.
- **[Debugging a failure](./ai-docs/src/10_debugging/LLMS.md)** Checking your environment, handling typed errors and diagnosing failures by symptom.
