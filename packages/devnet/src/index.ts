/**
 * Local blockchain environments for viem.
 *
 * The package root is the Promise API. The Effect API lives under
 * `devnet/effect`.
 *
 * @stability unstable
 * @since 0.1.0
 */
export {
  BinaryNotFound,
  DevnetError,
  Disposed,
  isDevnetError,
  ProcessCrashed,
  type Reason,
  StartupTimeout,
  Unsupported,
  VersionUnsupported
} from "./effect/DevnetError.ts"
