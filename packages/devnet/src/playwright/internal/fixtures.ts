/**
 * The Playwright fixtures behind `devnetTest`: the worker's devnet (its slot from global setup, or a devnet of its
 * own), per-test isolation and account, the injected wallet, RPC routing, the browser clock and failure reports.
 *
 * @since 0.0.1
 */
import { test as base, type TestInfo } from "@playwright/test"
import type { PrivateKeyAccount } from "viem"

import type * as Devnet from "../../effect/Devnet.ts"
import * as DevnetError from "../../effect/DevnetError.ts"
import type { SnapshotValue } from "../../effect/internal/snapshotStore.ts"
import { buildReport, cursorOf } from "../../internal/testing/attachments.ts"
import { snapshotSlot } from "../../internal/testing/slotHandle.ts"
import { redactText } from "../../viem/internal/redact.ts"
import { attachWorker } from "./attach.ts"
import { installWallet } from "./bridge.ts"
import { type ClockSync, makeClockSync, syncedHandle } from "./clock.ts"
import { installRouting } from "./routing.ts"
import type { WalletRequest } from "./wallet.ts"

/**
 * The options of `devnetTest`, untyped by chain.
 *
 * @internal
 */
export interface FixtureOptions {
  readonly wallet?: false | {
    readonly chain?: string | undefined
    readonly approval?: "auto" | "manual" | undefined
    readonly announce?:
      | { readonly eip6963?: boolean | undefined; readonly windowEthereum?: boolean | undefined }
      | undefined
    readonly info?: {
      readonly name?: string | undefined
      readonly rdns?: string | undefined
      readonly icon?: string | undefined
    } | undefined
    readonly connected?: boolean | undefined
  } | undefined
  readonly clock?: "chain" | "none" | undefined
  readonly isolation?: "test" | "none" | undefined
  readonly rpcRouting?: boolean | undefined
  readonly startupTimeout?: number | undefined
}

interface ChainView {
  readonly name: string
  readonly chainId: number
  readonly rpcUrl: string
  readonly wsUrl: string
}

interface Handle {
  readonly chains: Readonly<Record<string, ChainView>>
  readonly accounts: { readonly derive: (label: string) => Promise<PrivateKeyAccount> }
  readonly clock: { readonly now: () => Promise<bigint> }
  readonly snapshot: () => Promise<SnapshotValue>
  readonly revert: (snapshot: SnapshotValue) => Promise<void>
  readonly reset: () => Promise<void>
  readonly stop: () => Promise<void>
}

interface Worker {
  readonly session: string
  readonly control: { readonly url: string; readonly token: string; readonly slot: number } | undefined
  readonly logFile: string | undefined
  readonly clocks: ClockSync
}

const workers = new WeakMap<object, Worker>()

const unsupported = (capability: string, engine: string) =>
  new DevnetError.DevnetError({
    module: "playwright",
    method: "devnetTest",
    reason: new DevnetError.Unsupported({ capability, engine })
  })

const chainsOf = (handle: Handle) => Object.values(handle.chains)

const describeLog = (wallet: InstalledWallet) => {
  const lines = wallet.requests.map((entry) =>
    `${entry.method} ${entry.params} → ${entry.outcome} ${entry.detail} ${entry.durationMs} ms`
  )
  const revert = wallet.lastRevert
  return [
    ...(revert === undefined
      ? []
      : [`last wallet revert: ${revert.message}${revert.data === undefined ? "" : ` (${revert.data})`}`]),
    ...(lines.length === 0 ? [] : ["wallet requests:", ...lines])
  ].join("\n")
}

type InstalledWallet = Awaited<ReturnType<typeof installWallet>>

interface TestFixtures {
  readonly devnetIsolation: undefined
  readonly account: PrivateKeyAccount
  readonly devnetRouting: undefined
  readonly devnetClock: undefined
  readonly devnetWallet: InstalledWallet | undefined
  readonly wallet: unknown
  readonly devnetAttachments: undefined
}

// Expected failures (`test.fail()`) get a report too: it explains them as well.
const failed = (testInfo: TestInfo) => testInfo.status !== "passed" && testInfo.status !== "skipped"

/**
 * Builds the fixtures for a declaration.
 *
 * @internal
 */
export const makeTest = (config: Devnet.Devnet.Any, options: FixtureOptions) => {
  const wallet = options.wallet === false ? undefined : options.wallet ?? {}
  return base.extend<TestFixtures, { readonly devnet: Handle }>({
    devnet: [
      // Playwright reads a fixture's dependencies from its first parameter, which must be a destructuring pattern.
      // oxlint-disable-next-line no-empty-pattern
      async ({}, use, workerInfo) => {
        const started = await attachWorker<Handle>(config, workerInfo.parallelIndex)
        const clocks = makeClockSync()
        const handle = options.clock === "none" ? started.handle : syncedHandle(started.handle, clocks)
        workers.set(handle, { session: started.session, control: started.control, logFile: started.logFile, clocks })
        try {
          await use(handle)
        } finally {
          await started.handle.stop()
        }
      },
      { scope: "worker", timeout: options.startupTimeout ?? 60_000, title: "devnet" }
    ],
    devnetIsolation: [
      async ({ devnet }, use) => {
        if (options.isolation === "none") return use(undefined)
        const { control } = workers.get(devnet)!
        let revert: () => Promise<void>
        if (control !== undefined) revert = await snapshotSlot(control)
        else {
          const taken = await devnet.snapshot()
          revert = () => devnet.revert(taken)
        }
        try {
          await use(undefined)
        } finally {
          await revert()
        }
      },
      { auto: true, box: true }
    ],
    account: async ({ devnet, devnetIsolation }, use, testInfo) => {
      void devnetIsolation
      const { session } = workers.get(devnet)!
      await use(
        await devnet.accounts.derive([session, testInfo.testId, testInfo.repeatEachIndex, testInfo.retry].join(" > "))
      )
    },
    devnetRouting: [
      async ({ context, devnet }, use) => {
        if (options.rpcRouting !== false) await installRouting(context, devnet.chains)
        await use(undefined)
      },
      { auto: true, box: true }
    ],
    devnetClock: [
      async ({ context, devnet, devnetIsolation }, use) => {
        void devnetIsolation
        if (options.clock === "none") return use(undefined)
        const unregister = await workers.get(devnet)!.clocks.register(context, await devnet.clock.now())
        try {
          await use(undefined)
        } finally {
          unregister()
        }
      },
      { auto: true, box: true }
    ],
    devnetWallet: [
      async ({ context, devnet, account }, use) => {
        if (wallet === undefined) return use(undefined)
        const chains = chainsOf(devnet)
        await use(
          await installWallet(context, {
            chains,
            chain: wallet.chain ?? chains[0]!.name,
            account,
            approval: wallet.approval ?? "auto",
            connected: wallet.connected ?? false,
            info: wallet.info,
            eip6963: wallet.announce?.eip6963 ?? true,
            windowEthereum: wallet.announce?.windowEthereum ?? true
          })
        )
      },
      { auto: true, box: true }
    ],
    wallet: async (
      { devnetWallet }: { readonly devnetWallet: InstalledWallet | undefined },
      use: (wallet: unknown) => Promise<void>,
      testInfo: TestInfo
    ) => {
      const installed = devnetWallet
      if (installed === undefined) throw unsupported("the wallet fixture", "devnetTest with wallet: false")
      const started = Date.now()
      // A wait ends a second before the test's timeout, so its message (with the pending requests) is the failure.
      const remaining = () => Math.max(0, (testInfo.timeout || 30_000) - (Date.now() - started) - 1000)
      await use({
        get account() {
          return installed.account
        },
        get chain() {
          return installed.chain
        },
        get requests() {
          return installed.requests
        },
        switchChain: installed.switchChain,
        setAccounts: installed.setAccounts,
        disconnect: installed.disconnect,
        pending: installed.pending,
        waitForRequest: (
          filter: { readonly method?: string | RegExp | undefined } = {},
          waitOptions?: { readonly timeout?: number | undefined }
        ) => installed.waitForRequest(filter, waitOptions?.timeout ?? remaining()),
        approve: installed.approve,
        reject: (request?: WalletRequest, error?: { readonly code?: number; readonly message?: string }) =>
          installed.reject(request, error)
      })
    },
    devnetAttachments: [
      async ({ devnet, devnetIsolation, devnetWallet }, use, testInfo) => {
        void devnetIsolation
        const worker = workers.get(devnet)!
        const chains = chainsOf(devnet) as unknown as Parameters<typeof cursorOf>[0]
        const cursor = cursorOf(chains, worker.logFile)
        await use(undefined)
        if (!failed(testInfo)) return
        const installed = devnetWallet
        const report = await buildReport({ error: testInfo.error, chains, cursor, logFile: worker.logFile })
        const body = installed === undefined ? report : redactText([], `${report}\n\n${describeLog(installed)}`)
        await testInfo.attach("devnet", { body, contentType: "text/plain" })
      },
      { auto: true, box: true }
    ]
  })
}
