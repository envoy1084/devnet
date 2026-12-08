/**
 * Pimlico's Alto as the `aa` module's bundler (`Bundler.alto(options)`): the user's `@pimlico/alto` 0.0.21, started
 * next to the chain and patched in memory for anvil.
 *
 * **Details**
 *
 * devnet starts Alto with `node --import <devnet's hooks> alto.js`, so its files are patched as they load and nothing
 * in `node_modules` changes: safe mode works on anvil's JS tracer, validation reads chain time instead of the wall
 * clock, the server binds `127.0.0.1` on a free port, and `debug_bundler_clearState` also forgets receipts. Every
 * patched file is checked against a pinned hash before Alto starts (`PatchFailed` otherwise). Keys go in a config file
 * readable by the user only, never on the command line.
 *
 * @stability unstable
 * @since 0.0.1
 */

/**
 * How Alto runs.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Options {
  /** The only supported version in this release. */
  readonly version?: "0.0.21" | undefined
  /** ERC-7562 validation with Alto's tracer (`true` by default; anvil 1.10's JS tracer runs it). */
  readonly safeMode?: boolean | undefined
  /** `"manual"` (default): operations wait for `flush`. `"auto"`: Alto bundles on its own interval. */
  readonly bundling?: "manual" | "auto" | undefined
  /** How many executor keys Alto sends bundles from; 3 by default and at least 3. */
  readonly executors?: number | undefined
  /** `"chain"` (default): validity windows are checked against the latest block's time, which `clock` moves. */
  readonly timeSource?: "chain" | "wall" | undefined
  /** After the devnet reverts: `"reset"` (default) clears Alto's state in place; `"restart"` starts a new Alto. */
  readonly onRevert?: "reset" | "restart" | undefined
  readonly logLevel?: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | undefined
  /** Extra Alto options, by CLI name, merged last. */
  readonly extraConfig?: Readonly<Record<string, string | number | boolean>> | undefined
}

/**
 * What `config` builds Alto's configuration from.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface ConfigInput {
  readonly rpcUrl: string
  readonly entryPoints: ReadonlyArray<string>
  readonly executorKeys: ReadonlyArray<string>
  readonly utilityKey: string
  readonly chainType: "default" | "op-stack"
  readonly options: Options
}

/**
 * Alto's configuration file, by CLI option name: port 0, debug endpoints on, safe mode and manual bundling unless the
 * options say otherwise, then `extraConfig`.
 *
 * **Example** (The configuration of one chain)
 *
 * ```ts import.meta.vitest
 * import { Alto } from "devnet/effect"
 *
 * const config = Alto.config({
 *   rpcUrl: "http://127.0.0.1:8545",
 *   entryPoints: ["0x0000000071727De22E5E9d8BAf0edAc6f37da032"],
 *   executorKeys: ["0x01", "0x02", "0x03"],
 *   utilityKey: "0x04",
 *   chainType: "default",
 *   options: {}
 * })
 * config["bundle-mode"] // => "manual"
 * config["safe-mode"] // => true
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const config = (input: ConfigInput): Readonly<Record<string, string | number | boolean>> => ({
  entrypoints: input.entryPoints.join(","),
  "rpc-url": input.rpcUrl,
  port: 0,
  "executor-private-keys": input.executorKeys.join(","),
  "utility-private-key": input.utilityKey,
  "safe-mode": input.options.safeMode ?? true,
  "enable-debug-endpoints": true,
  "bundle-mode": input.options.bundling ?? "manual",
  // Deterministic (CREATE2 from the utility key): a restarted Alto finds them deployed and writes nothing.
  "deploy-simulations-contract": true,
  "code-override-support": true,
  "expiration-check": true,
  "block-time": 100,
  "chain-type": input.chainType,
  "log-level": input.options.logLevel ?? "info",
  ...input.options.extraConfig
})
