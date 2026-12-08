/**
 * The CLI's failures: a `DevnetError` from the `cli` module, so every command reports errors the same way.
 *
 * @since 0.0.1
 */
import * as Data from "effect/Data"

import * as DevnetError from "../../effect/DevnetError.ts"
import { shortUrl } from "../../viem/internal/redact.ts"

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

const urlPattern = /\b(?:https?|wss?):\/\/[^\s"'<>)]+/g

/**
 * An error as lines for the terminal: its message and each cause below it, with every URL reduced to its host so an
 * RPC URL's API key never reaches the output.
 *
 * @internal
 */
export const formatError = (error: unknown): ReadonlyArray<string> => {
  const lines: Array<string> = []
  const seen = new Set<unknown>()
  let current: unknown = error
  while (current !== undefined && current !== null && !seen.has(current) && lines.length < 6) {
    seen.add(current)
    const message = current instanceof Error ? current.message : String(current)
    const first = message.split("\n")[0]!.replace(urlPattern, (url) => shortUrl(url))
    if (!lines.some((line) => line.endsWith(first))) {
      lines.push(lines.length === 0 ? `devnet: ${first}` : `  caused by: ${first}`)
    }
    const next = current as { readonly reason?: { readonly cause?: unknown }; readonly cause?: unknown }
    current = next.reason?.cause ?? next.cause
  }
  return lines
}
