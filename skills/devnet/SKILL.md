---
name: devnet
description: Move a project's blockchain tests onto devnet, so every test runs on a clean local chain and stops being flaky. Use when tests start anvil or hardhat by hand, share chain state, sleep or retry to wait for the chain, or fail on CI but pass locally.
---

# devnet

devnet starts local chains on anvil 1.10.1 from one declaration and runs every test between a snapshot and a revert,
so each test starts from the same state. Docs: https://github.com/envoy1084/devnet/tree/main/docs

## 1. Check the machine

```sh
pnpm add -D devnet viem vitest
pnpm exec devnet doctor
```

Fix every `fail` row before going on. If the `anvil` row fails, run `foundryup --install v1.10.1` and check again. A
`warn` row only matters for the feature it names (Rundler, Docker, Playwright browsers). devnet needs Node 22.19 or
later. Add `.devnet/` to `.gitignore`: devnet keeps its cache and run logs there.

## 2. Find the glue to replace

Read the test setup before changing anything. Note each place that:

- starts anvil, hardhat node or ganache (scripts, `globalSetup`, `docker compose`);
- deploys contracts or funds accounts before tests;
- resets state between tests (`evm_snapshot`, `evm_revert`, `loadFixture`, a "reset" helper);
- waits for the chain (`sleep`, polling loops, retries);
- moves time (`evm_increaseTime`, `time.increase`).

## 3. Declare the chains

```ts
// devnet.config.ts
import { defineDevnet, ethereum } from "devnet"

export default defineDevnet({ chains: { l1: ethereum() } })
```

Add chains the tests use, such as `op: opStack({ parent: "l1" })`. Fork a live chain with
`ethereum({ source: fork({ url: process.env.ETH_RPC!, blockNumber: 21_000_000n }) })`. Pin the block: an unpinned fork
is never cached and drifts between runs.

## 4. Run tests through the plugin

```ts
// vitest.config.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({ plugins: [devnet({ config: "./devnet.config.ts" })] })
```

```ts
// test/vault.test.ts
import { devnetTest } from "devnet/vitest"
import { parseEther } from "viem"
import { expect } from "vitest"
import Local from "../devnet.config.ts"

const test = devnetTest(Local)

test("sends ether", async ({ devnet, l1, account }) => {
  const bob = devnet.accounts[1]!.address
  await l1.send({ account, to: bob, value: parseEther("1") })
  expect(await l1.client.getBalance({ address: bob })).toBe(parseEther("10001"))
})
```

`account` is a fresh key funded with 100 ether for each test. Use it instead of shared dev accounts, so tests never
share nonces. `devnet.accounts` are anvil's ten dev accounts, 10,000 ether each at the start of every test.

## 5. Replace the glue

| Old                                                         | devnet                                                                                                      |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| A script that starts and kills anvil                        | The plugin; `pnpm exec devnet sweep` cleans up after crashes                                                |
| `evm_snapshot` / `evm_revert`, `loadFixture`, reset helpers | Nothing: every test is reverted for you                                                                     |
| `sleep`, polling, retries after a transaction               | `l1.send(...)`, which returns the receipt                                                                   |
| `evm_increaseTime` + `evm_mine`, `time.increase`            | `await devnet.clock.advance("1 day")`: mines one block on every chain at the new time                       |
| `anvil_setBalance`, impersonation helpers                   | `l1.setBalance`, `l1.fund`, `await using signer = await l1.impersonate({ address })`                        |
| Deploy scripts                                              | `l1.deploy({ artifact, args })` with `loadFoundryArtifact` or `loadHardhatArtifact` from `devnet/artifacts` |
| `expect(...).rejects` on reverts                            | `revertWith(l1.client, call, "reason")` from `devnet/assert`                                                |

Delete the old setup files once nothing imports them, and point the `test` script in `package.json` at
`vitest run`. Do not add sleeps, retries or longer timeouts to make a test pass:
on devnet a failing test is a real failure.

## 6. Prove it

```sh
pnpm exec vitest run
pnpm exec vitest run --sequence.shuffle
```

Both runs must pass with the same results. A test that passes alone and fails in the suite still depends on another
test: find the state it reads that it did not write.

When a test fails, devnet adds a report to it in Vitest's output: the chain's logs and the RPC calls since the test
began. A test that times out gets the report as a file, and devnet prints its path. A run that did not pass keeps its
logs in `.devnet/vitest/`. Read the report before changing code.

## More

- Account abstraction (bundler, paymaster, Alto, Rundler): `docs/guides/account-abstraction/`.
- Playwright with an injected wallet: `docs/guides/testing/test-a-dapp-with-playwright.md`.
- `@effect/vitest`: `docs/guides/testing/test-with-effect-vitest.md`.
- A devnet next to your app's dev server: `pnpm exec devnet up`.
