# Connect the test runner

Keep the project's existing runner. These examples use `devnet.config.ts` in the project root.
Adapt paths and selectors to the app. Add the relevant pieces to existing configs.

## Vitest

Use Vitest 5.1.x or a compatible 5.x release. Register the plugin in the project that owns the chain
tests. Its `config` path resolves from the Vitest root. In a monorepo check each project's root and
worker budget before adding another plugin.

```ts
// devnet.config.ts
import { defineDevnet, ethereum } from "devnet"

export default defineDevnet({ chains: { l1: ethereum() } })
```

```ts
// vitest.config.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [devnet({ config: "./devnet.config.ts" })]
})
```

Import `devnetTest` in the test or a shared fixture module. Destructure the fixtures directly in the
callback. Vitest parses that parameter to decide what to inject. A balance delta works even when
the project changes its initial funding.

```ts
// test/payment.test.ts
import { devnetTest } from "devnet/vitest"
import { parseEther } from "viem"
import { expect } from "vitest"
import config from "../devnet.config.ts"

const test = devnetTest(config)

test("credits the recipient", async ({ devnet, l1, account }) => {
  const to = devnet.accounts[1]!.address
  const before = await l1.client.getBalance({ address: to })
  const value = parseEther("1")

  await l1.send({ account, to, value })

  expect(await l1.client.getBalance({ address: to })).toBe(before + value)
})
```

Use separate files for parallel tests. `test.concurrent` on a shared slot conflicts with rollback.
For a file that needs a private devnet, see `devnetTest(config).isolated()` in the
[Vitest guide](https://github.com/envoy1084/devnet/blob/main/docs/guides/testing/test-with-vitest.md). Compare the [Vitest example](https://github.com/envoy1084/devnet/tree/main/examples/vitest).

For an existing `@effect/vitest` project keep its Effect declaration and the same plugin. Use
`DevnetTest.layer` and nest `DevnetTest.isolated` with `buildPerTest: true`. Take the signer from
`DevnetTest.TestAccount`. Follow the [Effect fixture guide](https://github.com/envoy1084/devnet/blob/main/docs/guides/testing/test-with-effect-vitest.md)
and [Effect test suite](https://github.com/envoy1084/devnet/tree/main/examples/effect-vitest).

## Playwright

Use `@playwright/test` and the browser the project tests. Install Chromium if needed with
`pnpm exec playwright install chromium`. Keep wallet flows in the browser.

```ts
// e2e/devnet.setup.ts
import { devnetGlobalSetup } from "devnet/playwright"
import config from "../devnet.config.ts"

export default devnetGlobalSetup(config)
```

Register that file as global setup. Keep any other setup and teardown the app needs. This Vite
example shares a web server across workers.

```ts
// playwright.config.ts
import { defineConfig } from "@playwright/test"
import { devnetAppEnv } from "devnet/playwright"
import config from "./devnet.config.ts"

const url = "http://127.0.0.1:5190"

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/devnet.setup.ts",
  use: { baseURL: url },
  webServer: {
    command: "pnpm exec vite --port 5190 --strictPort --host 127.0.0.1",
    url,
    env: devnetAppEnv(config, { prefix: "VITE" })
  }
})
```

Wire the browser's public client to `VITE_DEVNET_L1_RPC_URL` and `VITE_DEVNET_L1_CHAIN_ID`.
The `devnet.invalid` URLs let the browser context route traffic to its own slot. A backend or SSR
process cannot resolve them. Give server-side clients a real endpoint for the correct worker, or
run a separate backend per worker. Restart any reused dev server that read stale variables.

```ts
// e2e/connect.spec.ts
import { expect } from "@playwright/test"
import { devnetTest } from "devnet/playwright"
import config from "../devnet.config.ts"

const test = devnetTest(config, { wallet: { approval: "manual" } })

test("connects the requested account", async ({ page, wallet }) => {
  await page.goto("/")
  await page.getByRole("button", { name: "Connect" }).click()

  const request = await wallet.waitForRequest({
    method: /^(eth_requestAccounts|wallet_requestPermissions)$/
  })
  await wallet.approve(request)

  await expect(page.locator("#account")).toHaveText(wallet.account.address)
})
```

The injected wallet signs as the test account. For rejection coverage use `wallet.reject(request)`
and assert what the app displays. For [smart accounts](accounts.md), keep the app's SDK and
bundler flow. A connected EOA alone does not exercise ERC-4337.

See the [Playwright guide](https://github.com/envoy1084/devnet/blob/main/docs/guides/testing/test-a-dapp-with-playwright.md), [fixture options](https://github.com/envoy1084/devnet/blob/main/docs/reference/playwright.md)
and [working Vite app](https://github.com/envoy1084/devnet/tree/main/examples/playwright).

## Outside a runner

For a one-off script, follow the [viem script](https://github.com/envoy1084/devnet/tree/main/examples/viem-script). Scope `createDevnet(config)`
to the caller and dispose it even on failure. Plain Node scripts using `await using` need Node 24+.
If adapting a different runner, provide explicit isolation and teardown. For a persistent development
server, follow [devnet up](https://github.com/envoy1084/devnet/blob/main/docs/guides/command-line/run-a-devnet-for-your-app.md).
