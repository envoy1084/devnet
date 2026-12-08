/**
 * The global setup the devnet plugin adds to Vitest: it imports the declaration named in the plugin's options and
 * starts its slots before any worker runs.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Path from "node:path"
import type { TestProject } from "vitest/node"

import * as Devnet from "../effect/Devnet.ts"
import { runSession } from "../internal/testing/project.ts"

/**
 * Vitest's global setup hook: starts the slots and returns their teardown.
 *
 * @stability unstable
 * @category hooks
 * @since 0.0.1
 */
export const setup = async (project: TestProject): Promise<() => Promise<void>> => {
  const options = project.getProvidedContext()["devnet:options"]
  const file = Path.resolve(project.config.root, options.config)
  let loads = 0
  const load = async () => {
    // A query per load: the module runner keeps evaluated modules, so a rerun would see the old declaration.
    const exports = await project.import<Record<string, unknown>>(loads++ === 0 ? file : `${file}?devnet=${loads}`)
    const declaration = exports[options.export ?? "default"]
    if (!Devnet.isDevnet(declaration)) {
      throw new Error(
        `devnet: ${options.config} has no devnet declaration as its "${options.export ?? "default"}" export`
      )
    }
    return declaration
  }
  return runSession(project, await load(), options, load)
}
