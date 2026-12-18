# Testing applications

Use the integration for your test runner to start a devnet for each worker. If you are moving an existing suite, keep the original assertions as you replace the setup.

To run the example below, copy the three files into a directory in your project and run `pnpm exec vitest run --config 02_plugin.ts` from that directory.

- [Migrating an existing test suite](./01_migrate-an-existing-suite/index.md)
- [Writing integration tests with Vitest](./02_test-with-vitest/index.md)
- [Writing integration tests with @effect/vitest](./03_test-with-effect-vitest/index.md)
- [Testing a browser application with Playwright](./04_test-a-dapp-with-playwright/index.md)
- [Isolation and snapshots](./05_isolation-and-snapshots/index.md)
- [Debugging failures in parallel tests](./06_keep-parallel-tests-reliable/index.md)

## Sharing a deployment between tests

The Vitest plugin starts a devnet for each worker. Pass the declaration to
`devnetTest` to get a fixture for each chain. Put shared contracts in the
declaration and arrange the state needed by a particular test inside the test.

```ts
// 01_declaration.ts
import { defineDevnet, ethereum } from "devnet"
import { tokens } from "devnet/modules/tokens"

export default defineDevnet({
  chains: { l1: ethereum() },
  modules: [tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } })]
})
```

## Adding the plugin to Vitest

If you already have a Vitest config, add the plugin to the project that runs your
integration tests. The path is relative to the Vitest root.

```ts
// 02_plugin.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [devnet({ config: "./01_declaration.ts" })]
})
```

## Checking an allowance

Use the `account` fixture for a fresh signer in each test. Here we want to observe
a reset, so both tests use the same owner and spender from `devnet.accounts`.

```ts
// 03_allowance.test.ts
import { devnetTest } from "devnet/vitest"
import { encodeFunctionData } from "viem"
import { expect } from "vitest"
import Local from "./01_declaration.ts"

const test = devnetTest(Local)

test("allows the vault to spend exactly the amount approved", async ({ l1, devnet }) => {
  const [owner, vault] = devnet.accounts
  const amount = l1.tokens.units("USDC", "25")
  const { USDC } = l1.tokens

  await l1.send({
    account: owner!,
    to: USDC.address,
    data: encodeFunctionData({ abi: USDC.abi, functionName: "approve", args: [vault!.address, amount] })
  })

  expect(await USDC.read.allowance([owner!.address, vault!.address])).toBe(amount)
})

test("starts with no allowance", async ({ l1, devnet }) => {
  const [owner, vault] = devnet.accounts
  expect(await l1.tokens.USDC.read.allowance([owner!.address, vault!.address])).toBe(0n)
})
```
