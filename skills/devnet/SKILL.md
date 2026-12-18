---
name: devnet
description: Use devnet to write, migrate or debug TypeScript integration tests for blockchain applications. Use when working with viem, Anvil, Vitest, Playwright, smart accounts, paymasters, local forks or cross-chain messaging, including tests that fail in parallel or only in CI.
---

# Using devnet

Find the workspace that runs the tests. Check its package manager, test command and installed version of devnet.
If you are setting up devnet, add `devnet` and `viem` as development dependencies in that workspace.
Use the project's package manager to run `devnet doctor`.

Read `node_modules/devnet/AGENTS.md` in full. Follow the links for the task at hand.
The guides, API reference and source in that package match the version you are using.

- If dependencies are hoisted, resolve `devnet/package.json` from the workspace and look alongside it.
- If the package predates the bundled guides, use the [online guide](https://github.com/envoy1084/devnet/blob/main/LLMS.md).
  Check the signatures against the installed types before using an example from main.
- When configuring an agent for the project, add a short pointer to the installed guide in the project's
  instructions. Keep the existing instructions.

## Working with an existing suite

Read the failing assertion and run the original test before changing its setup. For a failure in CI,
keep the worker count and shuffle seed. Follow the migration guide under `ai-docs/src/02_testing/`.

Keep the application's public calls and assertions intact. Run the affected test and the surrounding suite
under the original conditions. Report any failure you can still reproduce.
