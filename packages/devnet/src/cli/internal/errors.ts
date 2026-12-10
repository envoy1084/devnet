/**
 * The CLI's failures: a `DevnetError` from the `cli` module, so every command reports errors the same way.
 *
 * @since 0.0.1
 */
import * as Data from "effect/Data"

import * as DevnetError from "../../effect/DevnetError.ts"

/**
 * A failure of a CLI command that is the user's to fix: a bad config path, an export that is not a devnet.
 *
 * @internal
 */
export const invalidConfig = (command: string, path: string, description: string): DevnetError.DevnetError =>
  new DevnetError.DevnetError({
    module: "cli",
    method: command,
    reason: new DevnetError.InvalidConfig({ path, description })
  })

/**
 * A check that failed: `state build --check`, `capture --verify-only`, `doctor`.
 *
 * @internal
 */
export class CheckFailed extends Data.TaggedError("CheckFailed")<{
  readonly check: string
  readonly problems: ReadonlyArray<string>
}> {}
