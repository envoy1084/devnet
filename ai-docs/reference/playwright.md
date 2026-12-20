# devnet/playwright

Testing dApps with Playwright: a global setup that starts one devnet per worker, fixtures that attach each worker
to its devnet and isolate every test with a snapshot, and an EIP-1193 test wallet injected into the page
(announced through EIP-6963 and as `window.ethereum`), with RPC routing for the dApp's own reads and a browser
clock in step with chain time.

```ts
import { … } from "devnet/playwright"
```

Since 0.0.1. Stability: unstable.

[API reference](README.md) · [Guides](../README.md) · [Constructors](#constructors) · [Hooks](#hooks) · [Models](#models)

## Constructors

### devnetAppEnv

Since 0.0.1. Stability: unstable.

The environment for the dApp's dev server: per chain, sentinel RPC and WebSocket URLs that each test's browser
routes to its worker's chain, and the chain id (`DEVNET_<CHAIN>_RPC_URL`, `DEVNET_<CHAIN>_WS_URL`,
`DEVNET_<CHAIN>_CHAIN_ID`; a fork without an explicit id has no chain id). The values are the same for every
worker.

```ts
declare function devnetAppEnv(
  config: Devnet.Devnet.Any,
  options?: { readonly prefix?: string | undefined }
): Record<string, string>
```

**Example** (`playwright.config.ts`)

```ts
import { defineConfig } from "@playwright/test"
import { devnetAppEnv } from "devnet/playwright"
import config from "./devnet.config.ts"

export default defineConfig({
  globalSetup: "./e2e/devnet.setup.ts",
  webServer: { command: "pnpm dev", url: "http://127.0.0.1:5173", env: devnetAppEnv(config, { prefix: "VITE" }) }
})
```

### devnetTest

Since 0.0.1. Stability: unstable.

Playwright's `test` with devnet fixtures for a declaration.

```ts
declare function devnetTest<const D extends Devnet.Devnet.Any>(
  config: D,
  options?: DevnetTestOptions<ChainNames<D>>
): DevnetTestType<D>
```

**Example** (`e2e/test.ts`)

```ts
import { devnetTest } from "devnet/playwright"
import config from "../devnet.config.ts"

export const test = devnetTest(config, { wallet: { approval: "auto" } })
export { expect } from "@playwright/test"

test("sends a transaction", async ({ page, devnet, wallet }) => {
  await page.goto("/")
  await page.getByRole("button", { name: "Connect" }).click()
  // …
})
```

## Hooks

### devnetGlobalSetup

Since 0.0.1. Stability: unstable.

A global setup for a declaration: starts one devnet per worker slot before any worker exists, and returns the
teardown that stops them. Workers find their devnet through `DEVNET_PLAYWRIGHT_DESCRIPTOR`.

```ts
declare function devnetGlobalSetup(
  config: Devnet.Devnet.Any,
  options?: DevnetGlobalSetupOptions
): (playwright: FullConfig) => Promise<() => Promise<void>>
```

**Example** (`e2e/devnet.setup.ts`)

```ts
import { devnetGlobalSetup } from "devnet/playwright"
import config from "../devnet.config.ts"

export default devnetGlobalSetup(config)
```

## Models

### DevnetGlobalSetupOptions

Since 0.0.1. Stability: unstable.

The options of `devnetGlobalSetup`.

```ts
interface DevnetGlobalSetupOptions {
  readonly instances?: "workers" | number | undefined
  readonly startupTimeout?: number | undefined
  readonly logsDir?: string | undefined
}
```

**Members**

- `instances`: How many devnets to start: one per worker (`config.workers`) by default.
- `startupTimeout`: How long starting them may take, in milliseconds (60 000 by default).
- `logsDir`: Where log files go: `.devnet/playwright` next to the Playwright config by default.

### DevnetTestFixtures

Since 0.0.1. Stability: unstable.

The test fixtures of `devnetTest`; those named `devnet…` run for every test.

```ts
interface DevnetTestFixtures<D> {
  readonly wallet: TestWallet<ChainNames<D>>
  readonly account: PrivateKeyAccount
  readonly devnetIsolation: void
  readonly devnetRouting: void
  readonly devnetClock: void
  readonly devnetAttachments: void
}
```

**Members**

- `wallet`: The injected wallet.
- `account`: The test's own key, funded on every chain: the wallet's account.
- `devnetIsolation`: Snapshots the devnet before the test and reverts after it.
- `devnetRouting`: Routes sentinel RPC URLs to the worker's chains.
- `devnetClock`: Installs the browser clock at chain time and keeps it there.
- `devnetAttachments`: Attaches the devnet report to a failing test.

### DevnetTestOptions

Since 0.0.1. Stability: unstable.

The options of `devnetTest`.

```ts
interface DevnetTestOptions<Chain extends string> {
  readonly wallet?:
    | false
    | {
      readonly chain?: Chain | undefined
      readonly approval?: "auto" | "manual" | undefined
      readonly announce?: {
        readonly eip6963?: boolean | undefined
        readonly windowEthereum?: boolean | undefined
      } | undefined
      readonly info?: {
        readonly name?: string | undefined
        readonly rdns?: string | undefined
        readonly icon?: string | undefined
      } | undefined
      readonly connected?: boolean | undefined
      readonly atomic?: boolean | undefined
      readonly paymaster?: boolean | undefined
    }
    | undefined
  readonly clock?: "chain" | "none" | undefined
  readonly isolation?: "test" | "none" | undefined
  readonly rpcRouting?: boolean | undefined
  readonly startupTimeout?: number | undefined
}
```

**Members**

- `wallet`: The injected wallet, or `false` for none.
- `wallet.chain`: The chain the wallet starts on: the first declared chain by default.
- `wallet.approval`: `"auto"` (default) answers every request; `"manual"` queues those a user approves.
- `wallet.announce`: Where the wallet is announced: EIP-6963 and `window.ethereum`, both on by default.
- `wallet.info`: The EIP-6963 identity: "Devnet", `local.devnet.wallet` and an inline icon by default.
- `wallet.connected`: Whether the dApp starts connected, like a returning user: `false` by default.
- `wallet.atomic`: Whether EIP-5792 bundles are atomic (all calls or none, through an `evm_snapshot`) and
  `wallet_getCapabilities` says so: `false` by default.
- `wallet.paymaster`: Whether the wallet reports and accepts ERC-7677's `paymasterService`; the account still pays.
- `clock`: `"chain"` (default) keeps the browser clock in step with chain time; `"none"` leaves it alone.
- `isolation`: `"test"` (default) reverts every test's changes after it; `"none"` keeps them.
- `rpcRouting`: Whether `devnetAppEnv`'s sentinel URLs reach this worker's chains: `true` by default.
- `startupTimeout`: How long attaching to (or starting) the worker's devnet may take, in milliseconds (60 000 by default).

### DevnetTestType

Since 0.0.1. Stability: unstable.

The `test` of `devnetTest`: Playwright's own fixtures and devnet's.

```ts
type DevnetTestType<D> = TestType<
  PlaywrightTestArgs & PlaywrightTestOptions & DevnetTestFixtures<D>,
  PlaywrightWorkerArgs & PlaywrightWorkerOptions & DevnetWorkerFixtures<D>
>
```

### DevnetWorkerFixtures

Since 0.0.1. Stability: unstable.

The worker fixture of `devnetTest`.

```ts
interface DevnetWorkerFixtures<D> {
  readonly devnet: DevnetHandle<D>
}
```

**Members**

- `devnet`: The worker's devnet: attached to its slot from global setup, or started by the worker without one.

### TestWallet

Since 0.0.1. Stability: unstable.

The injected wallet as a test controls it.

```ts
interface TestWallet<Chain extends string> {
  readonly account: PrivateKeyAccount
  readonly chain: Chain
  readonly requests: ReadonlyArray<WalletRequestLogEntry>
  readonly switchChain: (chain: Chain) => Promise<void>
  readonly setAccounts: (accounts: ReadonlyArray<PrivateKeyAccount>) => Promise<void>
  readonly disconnect: () => Promise<void>
  readonly pending: () => ReadonlyArray<WalletRequest>
  readonly waitForRequest: (
    filter?: { readonly method?: string | RegExp | undefined },
    options?: { readonly timeout?: number | undefined }
  ) => Promise<WalletRequest>
  readonly approve: (request?: WalletRequest) => Promise<unknown>
  readonly reject: (
    request?: WalletRequest,
    error?: { readonly code?: number | undefined; readonly message?: string | undefined }
  ) => Promise<void>
}
```

**Members**

- `account`: The account the wallet signs with: the test's own funded account, until `setAccounts`.
- `chain`: The chain the wallet is on.
- `requests`: Every request the wallet answered or rejected, oldest first (the last 200).
- `switchChain`: Switches chains and emits `chainChanged` in every frame.
- `setAccounts`: Replaces the accounts and emits `accountsChanged` when connected.
- `disconnect`: Disconnects: emits `disconnect` (4900) and `accountsChanged` with no accounts.
- `pending`: The requests waiting for approval, in manual mode.
- `waitForRequest`: The first pending request that matches, waiting for one up to `timeout` (the test's timeout by default).
- `approve`: Answers a pending request (the oldest by default) and returns what the page received.
- `reject`: Rejects a pending request (the oldest by default), with 4001 by default.

### WalletRequest

Since 0.0.1. Stability: unstable.

A request waiting for the test's approval, in manual mode.

```ts
interface WalletRequest {
  readonly id: number
  readonly method: string
  readonly params: unknown
  readonly origin: string
}
```

### WalletRequestLogEntry

Since 0.0.1. Stability: unstable.

One request as the wallet saw it.

```ts
interface WalletRequestLogEntry {
  readonly method: string
  readonly params: string
  readonly outcome: "result" | "error"
  readonly detail: string
  readonly durationMs: number
}
```
