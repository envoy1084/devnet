# Testing a browser application with Playwright

Use `devnetTest` from `devnet/playwright` to give the browser a wallet and route its RPC requests to the
worker's chains. This lets one development server serve several workers.

Check where the application reads state after a wallet action. A wallet connected to the right chain can still
leave the page showing stale data if its public client uses a fixed URL.

## Before you start

- `@playwright/test` 1.50 or later, and Chromium: `pnpm exec playwright install chromium`. Chromium is the browser
  devnet tests in CI.
- A dApp whose dev server reads its RPC URL and chain id from environment variables.
- A **declaration** in a file of its own, such as `devnet.config.ts`.

[examples/playwright](https://github.com/envoy1084/devnet/tree/main/examples/playwright) runs this setup end to end with a Vite app and wagmi.

## Declare the devnet

The configuration below uses a single chain. Add the same modules here that the application expects in the
browser, such as a token or a paymaster.

```ts
// devnet.config.ts
import { defineDevnet, ethereum } from "devnet"

export default defineDevnet({ chains: { l1: ethereum() } })
```

## Start the devnets in global setup

[`devnetGlobalSetup`](../../../reference/playwright.md#devnetglobalsetup) starts one devnet per Playwright worker before
any worker exists, and stops them after the run:

```ts
// e2e/devnet.setup.ts
import { devnetGlobalSetup } from "devnet/playwright"
import config from "../devnet.config.ts"

export default devnetGlobalSetup(config)
```

Each devnet is a **slot**. A worker attaches to the slot of its `parallelIndex` and resets it to the
**baseline** first, so a worker restarted after a failure starts clean.

When the defaults fit, skip the setup file and name the entry point instead:

```ts
// playwright.entry.config.ts
import { defineConfig } from "@playwright/test"

export default defineConfig({ globalSetup: "devnet/playwright/globalSetup" })
```

```sh
DEVNET_CONFIG=./devnet.config.ts pnpm exec playwright test
```

`DEVNET_CONFIG` is the declaration's module, relative to the working directory, and `DEVNET_CONFIG_EXPORT` names
the export (`default` by default). Without `DEVNET_CONFIG`, global setup fails with "DEVNET_CONFIG is not set".

## Give the dev server the devnet's URLs

[`devnetAppEnv`](../../../reference/playwright.md#devnetappenv) returns the variables to start your dev server with.
Pass `prefix: "VITE"` for a Vite app:

```ts
// playwright.config.ts
import { defineConfig, devices } from "@playwright/test"
import { devnetAppEnv } from "devnet/playwright"
import config from "./devnet.config.ts"

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/devnet.setup.ts",
  use: { baseURL: "http://127.0.0.1:5173" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "pnpm exec vite --port 5173 --strictPort --host 127.0.0.1",
    url: "http://127.0.0.1:5173",
    env: devnetAppEnv(config, { prefix: "VITE" })
  }
})
```

For a declaration with an `l1` and an OP Stack `op` chain, `devnetAppEnv` returns:

```text
VITE_DEVNET_L1_RPC_URL=http://devnet.invalid/rpc/l1
VITE_DEVNET_L1_WS_URL=ws://devnet.invalid/ws/l1
VITE_DEVNET_L1_CHAIN_ID=31337
VITE_DEVNET_OP_RPC_URL=http://devnet.invalid/rpc/op
VITE_DEVNET_OP_WS_URL=ws://devnet.invalid/ws/op
VITE_DEVNET_OP_CHAIN_ID=31338
```

The URLs are sentinels: `devnet.invalid` never resolves, and the values are the same for every worker. Each
test's browser context routes HTTP and WebSocket requests for them to its worker's chains. One dev server then
serves every worker, and the app's own reads see the same devnet as the wallet.

Without `prefix`, the names start with `DEVNET_`. A forked chain without an explicit `chainId` gets no
`_CHAIN_ID` variable.

## Write a test with the fixtures

[`devnetTest`](../../../reference/playwright.md#devnettest) returns Playwright's `test` with devnet's fixtures:

```ts
// e2e/send.spec.ts
import { expect } from "@playwright/test"
import { devnetTest } from "devnet/playwright"
import { parseEther } from "viem"
import config from "../devnet.config.ts"

const test = devnetTest(config)
const recipient = "0x000000000000000000000000000000000000dEaD"

test("connects the injected wallet and sends a transaction", async ({ page, wallet, devnet }) => {
  await page.goto("/")
  await page.getByRole("button", { name: "Connect" }).click()
  await expect(page.locator("#account")).toHaveText(wallet.account.address)

  await page.getByRole("button", { name: "Send" }).click()
  await expect(page.locator("#status")).toHaveText("mined: success")

  expect(await devnet.l1.client.getBalance({ address: recipient })).toBe(parseEther("0.01"))
})

test("starts each test from the baseline", async ({ devnet }) => {
  expect(await devnet.l1.client.getBalance({ address: recipient })).toBe(0n)
})
```

```sh
pnpm exec playwright test --reporter=list
```

The last assertion reads the recipient's balance through the worker's chain handle. Keep the browser assertion
too. If only the browser assertion fails, inspect which RPC URL the application used to refresh its balance.

| Fixture   | Scope  | What it is                                                                   |
| --------- | ------ | ---------------------------------------------------------------------------- |
| `devnet`  | worker | The devnet's **handle**: chains (`devnet.l1`), `clock`, `snapshot`, `revert` |
| `account` | test   | A key of the test's own, funded with 100 ether on every chain                |
| `wallet`  | test   | The injected wallet, signing with `account`                                  |

Each test runs between a **snapshot** and a revert of the whole devnet, so the second test sees no balance at
the recipient. `account` is a fresh key for each test, repeat and retry.

## Connect through the injected wallet

The wallet is an EIP-1193 provider, announced as "Devnet" (`local.devnet.wallet`) through EIP-6963 and set as
`window.ethereum`, in every frame. The dApp's production connector path runs unchanged: wagmi discovers it
through EIP-6963, and an `injected()` connector finds `window.ethereum`.

| Requests                                                              | What the wallet does                                                    |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `eth_requestAccounts`, `wallet_requestPermissions`                    | Connects and returns the account                                        |
| `personal_sign`, `eth_signTypedData_v4`                               | Signs locally with the account                                          |
| `eth_sendTransaction`                                                 | Signs and sends; the transaction is mined before the page sees the hash |
| `wallet_sendCalls`, `wallet_getCallsStatus`, `wallet_getCapabilities` | EIP-5792: one transaction per call, all or none with `atomic: true`     |
| `wallet_switchEthereumChain`, `wallet_addEthereumChain`               | Switches between the declared chains                                    |
| Any other method, except `eth_sign` and other `wallet_` methods       | Forwarded to the current chain                                          |

Failures carry EIP-1193 and JSON-RPC codes:

| Code | When                                                                                                  |
| ---- | ----------------------------------------------------------------------------------------------------- |
| 3    | A transaction reverts before it is sent; the message has the decoded reason ("execution reverted: …") |
| 4001 | The test rejected the request                                                                         |
| 4100 | A signing or sending request before the dApp connected                                                |
| 4200 | `eth_sign`, or a `wallet_` method the wallet does not implement                                       |
| 4900 | Emitted with `disconnect` when the test calls `wallet.disconnect()`                                   |
| 4902 | A chain id the devnet does not declare                                                                |

`atomic: true` makes EIP-5792 bundles all or none (inside an `evm_snapshot`), and `paymaster: true` reports
ERC-7677's `paymasterService`. See [Test batched calls with a wallet](../../04_accounts/04_test-batched-calls-with-a-wallet/index.md),
which uses the same implementation outside the browser.

From the test, `wallet.switchChain("op")`, `wallet.setAccounts([other])` and `wallet.disconnect()` emit the
provider events (`chainChanged`, `accountsChanged`, `disconnect`) in every frame. `wallet.requests` lists the
last 200 requests with their outcome.

## Approve requests by hand

`approval: "manual"` queues what a user approves in a real wallet (connecting, signing, sending) until the test
answers:

```ts
// e2e/approve.spec.ts
import { expect } from "@playwright/test"
import { devnetTest } from "devnet/playwright"
import config from "../devnet.config.ts"

const test = devnetTest(config, { wallet: { approval: "manual" } })

test("asks before sending", async ({ page, wallet }) => {
  await page.goto("/")
  await page.getByRole("button", { name: "Connect" }).click()
  await wallet.approve(await wallet.waitForRequest({ method: "wallet_requestPermissions" }))
  await expect(page.locator("#account")).toHaveText(wallet.account.address)

  await page.getByRole("button", { name: "Send" }).click()
  await wallet.reject(await wallet.waitForRequest({ method: "eth_sendTransaction" }))
  await expect(page.locator("#error")).toContainText("User rejected the request.")
})
```

`waitForRequest` returns the first pending request that matches `method`, a string or a `RegExp`. `approve` runs
it and returns what the page received. `reject` answers 4001 "User rejected the request." unless you pass
another `{ code, message }`.

wagmi connects with `wallet_requestPermissions`, not `eth_requestAccounts`. Wait for
`/^(eth_requestAccounts|wallet_requestPermissions)$/` when the dApp may use either.

A wait that finds nothing fails a second before the test's timeout, or after `{ timeout }` milliseconds, naming
the requests still pending:

```text
Error: devnet wallet: no eth_sendTransaction within 500 ms (pending: 0: wallet_requestPermissions)
```

## Keep the browser clock on chain time

Before the first navigation, the page's clock starts at chain time and then runs at wall speed.
`devnet.clock.advance` and `warp` fast-forward every page of the worker, so timers that became due fire once.
`revert` and `reset` set the page clock back:

```ts
// e2e/clock.spec.ts
import { expect } from "@playwright/test"
import { devnetTest } from "devnet/playwright"
import config from "../devnet.config.ts"

const test = devnetTest(config)

test("the page's Date.now() follows the devnet clock", async ({ devnet, page }) => {
  await page.goto("/")
  const advanced = await devnet.clock.advance("1 day")

  const pageSeconds = await page.evaluate(() => Math.floor(Date.now() / 1000))
  expect(Math.abs(pageSeconds - Number(advanced))).toBeLessThanOrEqual(2)
})
```

`clock: "none"` leaves the browser clock alone. See [The devnet clock](../../03_chains/06_the-devnet-clock/index.md).

## Read the failure report

A failing test gets a `devnet` attachment, expected failures (`test.fail()`) included. It holds the decoded
revert, the slot's log lines, the JSON-RPC calls since the test began, the wallet's last revert and its request
log:

```text
attachment #1: devnet (text/plain) ────────────────────────────────────────────
devnet report

wallet requests:
eth_accounts [] → result ["0xFE48fc8aE1792D5547fA8C179c0205eD72a32b36"] 0 ms
eth_chainId [] → result "0x7a69" 0 ms
wallet_requestPermissions [{"eth_accounts":{}}] → result [{"parentCapability":"eth_accounts","caveats":[]}] 2 ms
```

The list reporter prints the start of it; the HTML report has all of it. Remote URLs are reduced to their host.

## Configuration options

`devnetTest(config, options)`. See [`DevnetTestOptions`](../../../reference/playwright.md#devnettestoptions):

| Option             | Default                         | What it does                                   |
| ------------------ | ------------------------------- | ---------------------------------------------- |
| `wallet`           | `{}`                            | `false` injects no wallet                      |
| `wallet.chain`     | the first declared chain        | The chain the wallet starts on                 |
| `wallet.approval`  | `"auto"`                        | `"manual"` queues requests for the test        |
| `wallet.connected` | `false`                         | `true` starts connected, like a returning user |
| `wallet.announce`  | both on                         | `{ eip6963, windowEthereum }`                  |
| `wallet.info`      | "Devnet", `local.devnet.wallet` | The EIP-6963 `name`, `rdns` and `icon`         |
| `isolation`        | `"test"`                        | `"none"` keeps what tests write                |
| `clock`            | `"chain"`                       | `"none"` leaves the browser clock alone        |
| `rpcRouting`       | `true`                          | `false` stops routing the sentinel URLs        |
| `startupTimeout`   | `60000`                         | Milliseconds a worker may take to attach       |

`devnetGlobalSetup(config, { instances, startupTimeout, logsDir })` takes the number of devnets (one per worker
by default), how long they may take to start (60 000 ms) and where logs go (`.devnet/playwright` next to the
Playwright config).

## Limits

- No browser extensions, smart-account wallets, or providers in service workers and web workers.
- `wallet_sendCalls` is not atomic: it sends the calls one after the other.
- Firefox and WebKit are not tested in CI.
- Without the global setup, each worker starts a devnet of its own, which is slower and has no slot logs.

## Common errors

### `Unsupported`: a worker with `parallelIndex` n

The run has more workers than devnets, usually because `instances` is a fixed number. Set `workers` to at most
that number, or raise `instances`.

### `Unsupported`: the wallet fixture

The test uses `wallet` while `devnetTest` has `wallet: false`. Drop the option, or drop the fixture.

### The app's requests fail with a 404 naming the chains

The app requests a sentinel URL for a chain the declaration does not have, such as
`http://devnet.invalid/rpc/l2`. Use the names `devnetAppEnv` returns, and restart the dev server after renaming
a chain.

### The app's requests to `devnet.invalid` fail to resolve

They do not go through the test's browser context: the request is made from Node, from a service worker, or with
`rpcRouting: false`. Route them through the page, or give the server a real chain URL.

### `waitForRequest` times out with a connection request pending

The dApp connects with the other method. Wait for `/^(eth_requestAccounts|wallet_requestPermissions)$/`.

## Related guides

- [Keep parallel tests reliable](../06_keep-parallel-tests-reliable/index.md)
- [Run a devnet for your app](../../09_running/01_run-a-devnet-for-your-app/index.md)
- [Move chain time](../../03_chains/07_move-chain-time/index.md)
- [Isolation and snapshots](../05_isolation-and-snapshots/index.md)
