---
name: devnet
description: Migrate, write, or debug TypeScript blockchain integration tests with devnet and viem. Use for flaky Anvil or Hardhat suites, CI-only nonce or state races, Vitest isolation, Playwright wallet flows, ERC-4337 bundlers and paymasters, or cross-chain relays.
---

# devnet

Start with one user flow. Keep Forge unit, fuzz and invariant tests in place. Use devnet to test
how the app interacts with local chains. Preserve the behavior under test and its assertions.

## Reproduce before editing

1. Find the owning workspace, test command and CI job. For a failure, run the affected test alone
   and under the conditions that failed. Record the assertion, seed, worker count and first unexpected
   result. For new coverage, define the observable outcome and a failure case.
2. Trace a write from the app to its RPC and back to the assertion. Identify who starts nodes, sets
   chain IDs, signs, deploys contracts, funds accounts, mines blocks and relays messages. Check for
   fixed ports, shared keys, `evm_snapshot` / `evm_revert`, `loadFixture`, sleeps and retries.
3. Decide what must stay real. Keep the project's compiler, ABI, contract tests, SDK calls and
   rejection cases. If a Hardhat fixture both deploys and resets, move the deployment into the new
   baseline before removing the reset.

## Choose the path

Read only the references relevant to the task. Resolve them from this skill's directory, even
when working in another repository. For other features, look up the [guide](https://github.com/envoy1084/devnet/blob/main/docs/README.md)
or [API reference](https://github.com/envoy1084/devnet/blob/main/docs/reference/README.md). For plain Markdown, fetch
`https://raw.githubusercontent.com/envoy1084/devnet/main/<path>` using the path after `blob/main/`.
Check the installed types if the package version differs from `main`.

- [Test runners](references/runners.md) — Vitest plugin and fixtures, Effect suites, Playwright
  global setup, browser RPC routing, wallet approvals and standalone scripts.
- [Chains and contracts](references/state.md) — forks, time, funding, artifacts, reusable deployments,
  cached state, tokens and external services.
- [Smart accounts](references/accounts.md) — ERC-4337, sponsorship failures, manual bundling,
  Alto and Rundler.
- [Cross-chain tests](references/relays.md) — OP Stack deposits, pending state across a browser reload,
  withdrawals, interop and Arbitrum.
- [Diagnose a failure](references/failures.md) — parallel-only failures, reports, stuck operations
  and CI reproduction.

## Set up the project

Use the project's package manager in the workspace that runs the tests. Check existing versions before
adding dependencies. These commands assume pnpm and a new installation.

```sh
pnpm add -D devnet viem
pnpm exec devnet doctor
```

Check the [installation requirements](https://github.com/envoy1084/devnet/blob/main/docs/getting-started/installation.md). For devnet 0.0.3 use Node 22.19+
and Anvil 1.10.1 (`foundryup --install v1.10.1`). Resolve failed checks and warnings for features
you use. For a new suite, add `vitest` or `@playwright/test` as needed. Keep local run logs and
caches out of Git with `.devnet/` unless the project intentionally versions a state cache.

Start with the smallest declaration that matches the app. Reuse an existing declaration if present.
Import the same module from the runner setup and tests. Keep it free of process startup and test hooks.

```ts
// devnet.config.ts
import { defineDevnet, ethereum } from "devnet"

export default defineDevnet({ chains: { l1: ethereum() } })
```

## Migrate one test at a time

- For Vitest or Playwright, use the `devnetTest` fixture and its fresh, funded `account`. Each worker gets a devnet
  (a slot). The default fixture snapshots and reverts the slot for each test. A client pointed at
  `localhost:8545` can bypass all of this. Check readers as well as signers. Remove redundant
  per-test resets once the fixture owns rollback. Keep snapshots used to test alternate outcomes
  within a single test.
- Replace each wait with evidence. `await l1.send(...)` returns a mined receipt. For a viem transaction hash,
  use `await l1.client.waitForTransactionReceipt({ hash })` and check its status. For cross-chain flows,
  verify delivery on L2 separately. Keep the browser assertion that checks what the user sees.
- Replace `evm_increaseTime` plus `evm_mine` with `await devnet.clock.advance("1 day")` when testing
  a chain deadline. For a UI or indexer, wait for its observable result instead.
- Put shared deployments in setup. Arrange balances, permissions and deadlines specific to a test
  inside that test. Await all writes before it returns. Clean up off-chain state separately.
- Keep the runner's plugins, projects, web server, existing test scripts and CI coverage. Retire
  superseded startup and reset code only after checking every caller, including CI and local dev.

## Prove the change

Run the migrated test, the original failure conditions and the surrounding suite. Use the project's
normal commands and the stress check for that runner.

```sh
pnpm exec vitest run --sequence.shuffle --repeats 2
pnpm exec playwright test --repeat-each=2 --workers=2
```

Check that multiple workers actually ran when testing parallelism. For Vitest use multiple test
files. Do not make a failure disappear by serializing CI, increasing retries, adding sleeps or
weakening assertions. If it still fails, [read the report](references/failures.md) before editing
the app. Report the original symptom, what changed, commands and results, and any paths still untested.
