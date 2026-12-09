/**
 * The errors of the bundler backends that run an external bundler (Alto, Rundler).
 *
 * @since 0.0.1
 */
import * as DevnetError from "../../DevnetError.ts"

/**
 * Returns the `failed` and `unsupported` error builders of one external bundler backend.
 *
 * @internal
 */
export const backendErrors = (module: "Alto" | "Rundler") => {
  const bundler = module.toLowerCase()
  return {
    failed: (operation: string, description: string, cause?: unknown) =>
      new DevnetError.DevnetError({
        module,
        method: operation,
        reason: new DevnetError.BundlerFailed({ bundler, operation, description, cause })
      }),
    unsupported: (capability: string, engine: string) =>
      new DevnetError.DevnetError({
        module,
        method: "start",
        reason: new DevnetError.Unsupported({ capability, engine })
      })
  }
}
