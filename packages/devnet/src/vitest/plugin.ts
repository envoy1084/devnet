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
import * as Path from "node:path"
import { fileURLToPath } from "node:url"

import type { Plugin } from "vitest/config"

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
   * since slots start together and compete for the machine. On a timeout, the error names each slot still starting and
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
 * The plugin `devnet` returns: a Vite plugin whose `config` hook adds devnet's global setup, and whose `transform`
 * keeps the file URLs of the declaration's modules in client environments.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface DevnetVitePlugin extends Pick<Plugin, "configureServer" | "transform" | "applyToEnvironment"> {
  readonly name: "devnet"
  config(): { readonly test: Readonly<Record<string, unknown>> }
}

// The global setup next to this file: `globalSetup.ts` from source, `globalSetup.js` from dist.
const globalSetupFile = fileURLToPath(new URL(`./globalSetup${import.meta.url.slice(-3)}`, import.meta.url))

// Vite's own types, through the `Plugin` that `vitest/config` re-exports: devnet does not depend on vite itself.
type ViteDevServer = Parameters<Extract<NonNullable<Plugin["configureServer"]>, (...args: never) => unknown>>[0]
type ModuleNode = ViteDevServer["environments"][string]["moduleGraph"]["idToModuleMap"] extends
  Map<string, infer Node> ? Node : never

// What client environments rewrite: Vite's `vite:asset-import-meta-url` the path into a served one, and Vitest's
// `vitest:normalize-url` the base into `self.location`. Neither matches `new URL("…", (import.meta.url))`, which
// means the same.
const assetUrl = /\bnew\s+URL\s*\(\s*('[^']+'|"[^"]+"|`[^`]+`)\s*,\s*import\.meta\.url\s*(?:,\s*)?\)/g

// The files of the modules the global setup loaded for the declaration, in Vitest's own (server) environment.
const declarationFiles = (server: ViteDevServer, declaration: string): ReadonlySet<string> => {
  const files = new Set<string>()
  const visit = (node: ModuleNode) => {
    if (node.file === null || files.has(node.file)) return
    files.add(node.file)
    node.importedModules.forEach(visit)
  }
  server.environments["__vitest__"]?.moduleGraph.getModulesByFile(declaration)?.forEach(visit)
  return files
}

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
 * In a client environment (`jsdom`, `happy-dom`), Vite rewrites `new URL("…", import.meta.url)` into a served URL,
 * which breaks a declaration that reads its own files. The plugin keeps those URLs file URLs in every module the
 * declaration imports; other modules are transformed as before.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const devnet = (options: DevnetPluginOptions): DevnetVitePlugin => {
  let server: ViteDevServer | undefined
  return {
    name: "devnet",
    config() {
      // Vite concatenates arrays: this entry is added after the user's global setup files.
      return { test: { globalSetup: [globalSetupFile], provide: { "devnet:options": options } } }
    },
    configureServer(viteServer) {
      server = viteServer
    },
    applyToEnvironment(environment) {
      return environment.config.consumer === "client"
    },
    transform: {
      // Not the global pattern itself: `test` on a global pattern resumes from its last match.
      filter: { code: new RegExp(assetUrl.source) },
      handler(code, id) {
        if (server === undefined) return undefined
        // The global setup loaded the declaration before any worker asks for a module, so the graph is complete.
        const files = declarationFiles(server, Path.resolve(server.config.root, options.config))
        if (!files.has(id.split("?")[0]!)) return undefined
        // Changed inside a line, so the source map of the lines still holds.
        return { code: code.replace(assetUrl, (url) => url.replace("import.meta.url", "(import.meta.url)")), map: null }
      }
    }
  }
}
