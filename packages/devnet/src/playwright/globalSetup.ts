/**
 * A Playwright global setup that takes no options: `globalSetup: "devnet/playwright/globalSetup"`, with the
 * declaration named by environment variables.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { FullConfig } from "@playwright/test"
import * as Path from "node:path"
import { pathToFileURL } from "node:url"

import * as Devnet from "../effect/Devnet.ts"
// devnetGlobalSetup is defined in the devnet/playwright entry itself, not re-exported from another module.
// oxlint-disable-next-line effect/no-import-from-barrel-package
import { devnetGlobalSetup } from "./index.ts"

/**
 * Starts one devnet per worker for the declaration that `DEVNET_CONFIG` names, and returns the teardown that stops
 * them, as `devnetGlobalSetup(declaration)` does.
 *
 * **When to use**
 *
 * Use when the defaults of `devnetGlobalSetup` fit, so the Playwright config needs no setup file of its own.
 *
 * **Details**
 *
 * `DEVNET_CONFIG` is the path of the module that declares the devnet, relative to the working directory;
 * `DEVNET_CONFIG_EXPORT` names the export that holds it (`default` by default).
 *
 * **Gotchas**
 *
 * Rejects when `DEVNET_CONFIG` is not set, or when the export is not a devnet declaration.
 *
 * **Example** (`playwright.config.ts`, run with `DEVNET_CONFIG=./devnet.config.ts`)
 *
 * ```ts
 * import { defineConfig } from "@playwright/test"
 *
 * export default defineConfig({ globalSetup: "devnet/playwright/globalSetup" })
 * ```
 *
 * @see {@link devnetGlobalSetup} for options such as the number of devnets and the logs directory
 * @stability unstable
 * @category hooks
 * @since 0.0.1
 */
const globalSetup: (config: FullConfig) => Promise<() => Promise<void>> = async (config) => {
  const file = process.env["DEVNET_CONFIG"]
  if (file === undefined || file === "") {
    throw new Error(
      "devnet: DEVNET_CONFIG is not set; set it to the module that declares the devnet, or use devnetGlobalSetup"
    )
  }
  const name = process.env["DEVNET_CONFIG_EXPORT"] || "default"

  const exports = (await import(pathToFileURL(Path.resolve(file)).href)) as Readonly<Record<string, unknown>>
  const declaration = exports[name]
  if (!Devnet.isDevnet(declaration)) {
    throw new Error(
      `devnet: the export "${name}" of ${file} is not a devnet declaration; set DEVNET_CONFIG_EXPORT to the export that is`
    )
  }

  return devnetGlobalSetup(declaration)(config)
}

export default globalSetup
