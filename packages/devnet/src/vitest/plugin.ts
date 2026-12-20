/**
 * The devnet Vite plugin for Vitest: one devnet per worker slot, started and prewarmed before any worker exists.
 *
 * **Example** (A Vitest config)
 *
 * ```ts
 * import { devnet } from "devnet/vitest/plugin"
 * import { defineConfig } from "vitest/config"
 *
 * export default defineConfig({ plugins: [devnet({ config: "./test/devnet.ts" })] })
 * ```
 *
 * @stability unstable
 * @since 0.0.1
 */
import { fileURLToPath } from "node:url"

import type * as Devnet from "../effect/Devnet.ts"
import type { Descriptor } from "./descriptor.ts"

/**
 * The options of the plugin and of `setupDevnet`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface DevnetPluginOptions {
  /** The module that exports the declaration, resolved against the Vitest root. */
  readonly config: string
  /** The export of that module holding the declaration; `"default"` by default. */
  readonly export?: string | undefined
  /** How many devnets to start; the worker budget by default (`"auto"`). */
  readonly slots?: number | "auto" | undefined
  /** How the worker budget is sized: the cores to count (all) and the cores kept for the main process (1). */
  readonly budget?: { readonly cores?: number | undefined; readonly reserve?: number | undefined } | undefined
  /**
   * `"snapshot"` (default) reverts every chain after each test; `"none"` keeps what a test wrote. `devnetTest` and
   * `DevnetTest.isolated` both follow it.
   */
  readonly isolation?: "snapshot" | "none" | undefined
  /** In watch mode, revert slots to their baseline on a rerun instead of restarting them (default `true`). */
  readonly reuse?: boolean | undefined
  /** When failing tests get the devnet report: `"on-failure"` (default), `"always"` or `"never"`. */
  readonly attachments?: "on-failure" | "always" | "never" | undefined
  /**
   * Where slot log files and failure reports go; `<root>/.devnet/vitest` by default. Slot logs are deleted after a run
   * whose tests all passed, and kept otherwise.
   */
  readonly logsDir?: string | undefined
  /**
   * How long all slots may take to start, in milliseconds: by default 60 000 plus 15 000 for each slot after the first,
   * since those start together and compete for the machine. On a timeout, the error names each slot still starting and
   * the startup steps it waits on (`chain:l1`, `setup:l1`, `module:aa`).
   */
  readonly startupTimeout?: number | undefined
  /**
   * The manifest of a running devnet (`devnet up` writes `.devnet/manifest.json`), resolved against the Vitest root.
   * When set, no slot starts: the run uses that devnet, with one worker (`maxWorkers` becomes 1). The manifest must
   * exist and come from the same declaration as `config`. Each test still runs between a snapshot and a revert, done
   * by the worker on the chains only: what the devnet's process keeps in memory (a dev bundler's mempool, paymaster
   * policies, Tempo sponsors) is not reverted. `slots`, `budget`, `reuse` and `startupTimeout` do not apply.
   */
  readonly attach?: string | undefined
}

declare module "vitest" {
  interface ProvidedContext {
    "devnet:options": DevnetPluginOptions
    /** What workers follow, from the plugin or `setupDevnet` alike. */
    "devnet:tests": {
      readonly isolation: "snapshot" | "none"
      readonly attachments: "on-failure" | "always" | "never"
    }
    "devnet:descriptor": Descriptor
    "devnet:attached": {
      readonly session: string
      readonly manifest: Devnet.Manifest
      readonly reportsDir: string
    }
  }
}

/**
 * The plugin `devnet` returns: a Vite plugin whose `config` hook adds devnet's global setup.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface DevnetVitePlugin {
  readonly name: "devnet"
  config(): { readonly test: Readonly<Record<string, unknown>> }
}

// The global setup next to this file: `globalSetup.ts` from source, `globalSetup.js` from dist.
const globalSetupFile = fileURLToPath(new URL(`./globalSetup${import.meta.url.slice(-3)}`, import.meta.url))

/**
 * Adds devnet's global setup to Vitest (beside the user's) and hands it the options.
 *
 * **Details**
 *
 * The global setup imports `options.config`, starts `min(slots, maxWorkers)` devnets before any worker runs, lowers
 * `maxWorkers` to that count so every worker has a devnet, and gives workers their slot's manifest through
 * `inject("devnet:descriptor")`. It also sets `sequence.concurrent` to `false`, since tests on one slot run one at a
 * time. Nothing else in the user's config changes.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const devnet = (options: DevnetPluginOptions): DevnetVitePlugin => ({
  name: "devnet",
  config() {
    // Vite concatenates arrays: this entry is added after the user's global setup files.
    return { test: { globalSetup: [globalSetupFile], provide: { "devnet:options": options } } }
  }
})
