/**
 * @since 0.0.1
 */
import type * as PlatformError from "effect/PlatformError"

import * as DevnetError from "../DevnetError.ts"

/**
 * Translates a platform failure from spawning or probing a binary into a `DevnetError`: a missing file is
 * `BinaryNotFound`, a file that cannot be executed is `BinaryNotFound` with the hint "not executable", and anything
 * else is a crash during startup. The platform error is kept as the cause.
 *
 * @internal
 */
export const fromPlatformError = (error: PlatformError.PlatformError, context: {
  readonly module: string
  readonly method: string
  readonly binary: string
  readonly path?: string | undefined
  readonly chain?: string | undefined
}): DevnetError.DevnetError => {
  const { binary, chain, method, module } = context
  const searched = [context.path ?? binary]
  const tag = error.reason._tag

  const reason = tag === "NotFound"
    ? new DevnetError.BinaryNotFound({ binary, searched, cause: error })
    : tag === "PermissionDenied"
    ? new DevnetError.BinaryNotFound({ binary, searched, hint: "not executable", cause: error })
    : new DevnetError.ProcessCrashed({ process: binary, phase: "Startup", outputTail: [], cause: error })

  return new DevnetError.DevnetError({ module, method, chain, reason })
}
