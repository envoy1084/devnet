/**
 * Testing with Vitest: the explicit global setup, the fixtures and the descriptor workers receive.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { PrivateKeyAccount } from "viem/accounts"
import { inject, type TestAPI, type TestContext } from "vitest"
import type { TestProject } from "vitest/node"

import type * as Devnet from "../effect/Devnet.ts"
import type { DevnetHandle } from "../effect/internal/surface.ts"
import type { DevnetTypeError } from "../effect/internal/typeError.ts"
import { annotateReport, makeTest } from "../internal/testing/fixtures.ts"
import { runSession } from "../internal/testing/project.ts"
import { reportingBody, wrapTest } from "../internal/testing/wrapTest.ts"
import type { Descriptor } from "./descriptor.ts"
import type { DevnetPluginOptions } from "./plugin.ts"

export type {
  /**
   * What devnet's global setup gives each worker.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  Descriptor,
  /**
   * The options of the plugin and of `setupDevnet`.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  DevnetPluginOptions
}

/**
 * A global setup for a declaration, for configs that list their global setup files instead of using the plugin.
 *
 * **Example** (`test/globalSetup.ts`)
 *
 * ```ts
 * import { setupDevnet } from "devnet/vitest"
 * import config from "./devnet.ts"
 *
 * export const setup = setupDevnet(config)
 * ```
 *
 * @stability unstable
 * @category hooks
 * @since 0.0.1
 */
export const setupDevnet = (
  config: Devnet.Devnet.Any,
  options: Omit<DevnetPluginOptions, "config" | "export"> = {}
): (project: TestProject) => Promise<() => Promise<void>> =>
(project) => runSession(project, config, options)

type ContextKey = keyof TestContext | "devnet" | "account"

/**
 * One fixture per chain of the declaration (`app` for `devnet.app`), except chains named like a test context key.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ChainFixtures<D> = {
  readonly [K in Devnet.Devnet.ChainName<D> as K extends ContextKey ? never : K]: DevnetHandle<D>[K]
}

/**
 * The fixtures of `devnetTest`: the devnet handle, a funded account of the test's own, and each chain.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type DevnetFixtures<D> =
  & { readonly devnet: DevnetHandle<D>; readonly account: PrivateKeyAccount }
  & ChainFixtures<D>

/**
 * The test function `devnetTest` returns, with `isolated()` for files that need a devnet of their own.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type DevnetTestAPI<D> = TestAPI<DevnetFixtures<D>> & {
  /** A test function whose file gets a private devnet, started from the slot's baseline and stopped after the file. */
  readonly isolated: () => TestAPI<DevnetFixtures<D>>
}

/**
 * The options of `devnetTest`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface DevnetTestOptions {
  /** `"snapshot"` reverts every chain and participant after each test (the plugin's setting, else the default). */
  readonly isolation?: "snapshot" | "none" | undefined
  /** When failing tests get the devnet report (the plugin's setting, else `"on-failure"`). */
  readonly attachments?: "on-failure" | "always" | "never" | undefined
  /** How each test's account is funded: ether (100 by default) and, on Tempo chains, the fee token. */
  readonly fund?: { readonly native?: bigint | undefined; readonly feeToken?: bigint | undefined } | undefined
}

/**
 * Vitest's `test` with devnet fixtures, typed from the declaration.
 *
 * **Details**
 *
 * With the plugin, each worker attaches to its slot's devnet; without it, each worker starts a devnet of its own.
 * Every test runs between a snapshot and a revert of every chain and participant (bundler mempools, paymaster
 * policies, Tempo sponsors, modules), so tests never see each other's writes. Tests on one slot run one at a time: a
 * concurrent test fails at once with `Unsupported`. `account` is a fresh key per test (and per repeat and retry),
 * funded without a transaction on every chain. The handle's calls are bound to the test's `signal`: when Vitest
 * aborts the test (a timeout), a pending call rejects with the test's abort reason.
 *
 * **Example** (A test file)
 *
 * ```ts
 * import { devnetTest } from "devnet/vitest"
 * import Local from "./devnet.ts"
 *
 * const test = devnetTest(Local)
 *
 * test("sends", async ({ l1, account }) => {
 *   await l1.send({ account, to: "0x…", value: 1n })
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const devnetTest = <const D extends Devnet.Devnet.Any>(
  config: D,
  options: DevnetTestOptions = {}
): [Extract<Devnet.Devnet.ChainName<D>, ContextKey>] extends [never] ? DevnetTestAPI<D>
  : DevnetTypeError<
    `devnet: chain "${Extract<
      Devnet.Devnet.ChainName<D>,
      ContextKey
    >}" is also a key of Vitest's test context; rename the chain`
  > =>
  Object.assign(withReports(makeTest(config, options, "slot"), options), {
    isolated: () => withReports(makeTest(config, options, "file"), options)
  }) as never

const withReports = <T extends object>(test: T, options: DevnetTestOptions): T => {
  const attachments = options.attachments ?? inject("devnet:options")?.attachments ?? "on-failure"
  return attachments === "never" ? test : wrapTest(test, reportingBody(annotateReport, attachments === "always"))
}
