/**
 * Testing dApps with Playwright: a global setup that starts one devnet per worker, fixtures that attach each worker
 * to its devnet and isolate every test with a snapshot, and an EIP-1193 test wallet injected into the page
 * (announced through EIP-6963 and as `window.ethereum`), with RPC routing for the dApp's own reads and a browser
 * clock in step with chain time.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type {
  FullConfig,
  PlaywrightTestArgs,
  PlaywrightTestOptions,
  PlaywrightWorkerArgs,
  PlaywrightWorkerOptions,
  TestType
} from "@playwright/test"
import * as Path from "node:path"
import type { PrivateKeyAccount } from "viem"

import type * as Devnet from "../effect/Devnet.ts"
import { resolveChainIds, upperSnake } from "../effect/internal/names.ts"
import type { ChainNames, DevnetHandle } from "../effect/internal/surface.ts"
import { makeTest } from "./internal/fixtures.ts"
import { startHost } from "./internal/host.ts"
import { sentinelUrls } from "./internal/routing.ts"
import type { WalletRequest, WalletRequestLogEntry } from "./internal/wallet.ts"

export type {
  /**
   * A request waiting for the test's approval, in manual mode.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  WalletRequest,
  /**
   * One request as the wallet saw it.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  WalletRequestLogEntry
}

/**
 * The options of `devnetGlobalSetup`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface DevnetGlobalSetupOptions {
  /** How many devnets to start: one per worker (`config.workers`) by default. */
  readonly instances?: "workers" | number | undefined
  /** How long starting them may take, in milliseconds (60 000 by default). */
  readonly startupTimeout?: number | undefined
  /** Where log files go: `.devnet/playwright` next to the Playwright config by default. */
  readonly logsDir?: string | undefined
}

/**
 * A global setup for a declaration: starts one devnet per worker slot before any worker exists, and returns the
 * teardown that stops them. Workers find their devnet through `DEVNET_PLAYWRIGHT_DESCRIPTOR`.
 *
 * **Example** (`e2e/devnet.setup.ts`)
 *
 * ```ts
 * import { devnetGlobalSetup } from "devnet/playwright"
 * import config from "../devnet.config.ts"
 *
 * export default devnetGlobalSetup(config)
 * ```
 *
 * @stability unstable
 * @category hooks
 * @since 0.0.1
 */
export const devnetGlobalSetup = (
  config: Devnet.Devnet.Any,
  options: DevnetGlobalSetupOptions = {}
): (playwright: FullConfig) => Promise<() => Promise<void>> =>
(playwright) =>
  startHost(config, {
    slots: Math.max(
      1,
      options.instances === undefined || options.instances === "workers"
        ? playwright.workers
        : options.instances
    ),
    startupTimeout: options.startupTimeout ?? 60_000,
    logsDir: options.logsDir ??
      Path.join(
        playwright.configFile === undefined ? process.cwd() : Path.dirname(playwright.configFile),
        ".devnet",
        "playwright"
      )
  })

/**
 * The environment for the dApp's dev server: per chain, sentinel RPC and WebSocket URLs that each test's browser
 * routes to its worker's chain, and the chain id (`DEVNET_<CHAIN>_RPC_URL`, `DEVNET_<CHAIN>_WS_URL`,
 * `DEVNET_<CHAIN>_CHAIN_ID`; a fork without an explicit id has no chain id). The values are the same for every
 * worker.
 *
 * **Example** (`playwright.config.ts`)
 *
 * ```ts
 * import { defineConfig } from "@playwright/test"
 * import { devnetAppEnv } from "devnet/playwright"
 * import config from "./devnet.config.ts"
 *
 * export default defineConfig({
 *   globalSetup: "./e2e/devnet.setup.ts",
 *   webServer: { command: "pnpm dev", url: "http://127.0.0.1:5173", env: devnetAppEnv(config, { prefix: "VITE" }) }
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const devnetAppEnv = (
  config: Devnet.Devnet.Any,
  options: { readonly prefix?: string | undefined } = {}
): Record<string, string> => {
  const prefix = options.prefix === undefined ? "DEVNET" : `${options.prefix}_DEVNET`
  const ids = resolveChainIds(config.chains)
  const env: Record<string, string> = {}
  for (const chain of Object.keys(config.chains)) {
    const name = `${prefix}_${upperSnake(chain)}`
    const urls = sentinelUrls(chain)
    env[`${name}_RPC_URL`] = urls.http
    env[`${name}_WS_URL`] = urls.ws
    const id = ids[chain]
    if (id !== undefined) env[`${name}_CHAIN_ID`] = String(id)
  }
  return env
}

/**
 * The options of `devnetTest`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface DevnetTestOptions<Chain extends string> {
  /** The injected wallet, or `false` for none. */
  readonly wallet?:
    | false
    | {
      /** The chain the wallet starts on: the first declared chain by default. */
      readonly chain?: Chain | undefined
      /** `"auto"` (default) answers every request; `"manual"` queues those a user approves. */
      readonly approval?: "auto" | "manual" | undefined
      /** Where the wallet is announced: EIP-6963 and `window.ethereum`, both on by default. */
      readonly announce?: {
        readonly eip6963?: boolean | undefined
        readonly windowEthereum?: boolean | undefined
      } | undefined
      /** The EIP-6963 identity: "Devnet", `local.devnet.wallet` and an inline icon by default. */
      readonly info?: {
        readonly name?: string | undefined
        readonly rdns?: string | undefined
        readonly icon?: string | undefined
      } | undefined
      /** Whether the dApp starts connected, like a returning user: `false` by default. */
      readonly connected?: boolean | undefined
      /**
       * Whether EIP-5792 bundles are atomic (all calls or none, through an `evm_snapshot`) and
       * `wallet_getCapabilities` says so: `false` by default.
       */
      readonly atomic?: boolean | undefined
      /** Whether the wallet reports and accepts ERC-7677's `paymasterService`; the account still pays. */
      readonly paymaster?: boolean | undefined
    }
    | undefined
  /** `"chain"` (default) keeps the browser clock in step with chain time; `"none"` leaves it alone. */
  readonly clock?: "chain" | "none" | undefined
  /** `"test"` (default) reverts every test's changes after it; `"none"` keeps them. */
  readonly isolation?: "test" | "none" | undefined
  /** Whether `devnetAppEnv`'s sentinel URLs reach this worker's chains: `true` by default. */
  readonly rpcRouting?: boolean | undefined
  /** How long attaching to (or starting) the worker's devnet may take, in milliseconds (60 000 by default). */
  readonly startupTimeout?: number | undefined
}

/**
 * The injected wallet as a test controls it.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface TestWallet<Chain extends string> {
  /** The account the wallet signs with: the test's own funded account, until `setAccounts`. */
  readonly account: PrivateKeyAccount
  /** The chain the wallet is on. */
  readonly chain: Chain
  /** Every request the wallet answered or rejected, oldest first (the last 200). */
  readonly requests: ReadonlyArray<WalletRequestLogEntry>
  /** Switches chains and emits `chainChanged` in every frame. */
  readonly switchChain: (chain: Chain) => Promise<void>
  /** Replaces the accounts and emits `accountsChanged` when connected. */
  readonly setAccounts: (accounts: ReadonlyArray<PrivateKeyAccount>) => Promise<void>
  /** Disconnects: emits `disconnect` (4900) and `accountsChanged` with no accounts. */
  readonly disconnect: () => Promise<void>
  /** The requests waiting for approval, in manual mode. */
  readonly pending: () => ReadonlyArray<WalletRequest>
  /** The first pending request that matches, waiting for one up to `timeout` (the test's timeout by default). */
  readonly waitForRequest: (
    filter?: { readonly method?: string | RegExp | undefined },
    options?: { readonly timeout?: number | undefined }
  ) => Promise<WalletRequest>
  /** Answers a pending request (the oldest by default) and returns what the page received. */
  readonly approve: (request?: WalletRequest) => Promise<unknown>
  /** Rejects a pending request (the oldest by default), with 4001 by default. */
  readonly reject: (
    request?: WalletRequest,
    error?: { readonly code?: number | undefined; readonly message?: string | undefined }
  ) => Promise<void>
}

/**
 * The worker fixture of `devnetTest`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface DevnetWorkerFixtures<D> {
  /** The worker's devnet: attached to its slot from global setup, or started by the worker without one. */
  readonly devnet: DevnetHandle<D>
}

/**
 * The test fixtures of `devnetTest`; those named `devnet…` run for every test.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface DevnetTestFixtures<D> {
  /** The injected wallet. */
  readonly wallet: TestWallet<ChainNames<D>>
  /** The test's own key, funded on every chain: the wallet's account. */
  readonly account: PrivateKeyAccount
  /** Snapshots the devnet before the test and reverts after it. */
  readonly devnetIsolation: void
  /** Routes sentinel RPC URLs to the worker's chains. */
  readonly devnetRouting: void
  /** Installs the browser clock at chain time and keeps it there. */
  readonly devnetClock: void
  /** Attaches the devnet report to a failing test. */
  readonly devnetAttachments: void
}

/**
 * The `test` of `devnetTest`: Playwright's own fixtures and devnet's.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type DevnetTestType<D> = TestType<
  PlaywrightTestArgs & PlaywrightTestOptions & DevnetTestFixtures<D>,
  PlaywrightWorkerArgs & PlaywrightWorkerOptions & DevnetWorkerFixtures<D>
>

/**
 * Playwright's `test` with devnet fixtures for a declaration.
 *
 * **Example** (`e2e/test.ts`)
 *
 * ```ts
 * import { devnetTest } from "devnet/playwright"
 * import config from "../devnet.config.ts"
 *
 * export const test = devnetTest(config, { wallet: { approval: "auto" } })
 * export { expect } from "@playwright/test"
 *
 * test("sends a transaction", async ({ page, devnet, wallet }) => {
 *   await page.goto("/")
 *   await page.getByRole("button", { name: "Connect" }).click()
 *   // …
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const devnetTest = <const D extends Devnet.Devnet.Any>(
  config: D,
  options: DevnetTestOptions<ChainNames<D>> = {}
): DevnetTestType<D> => makeTest(config, options) as unknown as DevnetTestType<D>
