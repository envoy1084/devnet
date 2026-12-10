/**
 * Alchemy's Rundler 0.11 as the `aa` module's bundler (`Bundler.rundler(options)`): the release binary,
 * sha256-pinned and downloaded on first use (or `DEVNET_RUNDLER_BINARY`), one process per EntryPoint behind one URL.
 *
 * **Details**
 *
 * Rundler bundles on demand only with a single builder, so devnet runs one Rundler per EntryPoint, each with its own
 * signer key, in manual bundling mode, behind a router. Signer keys go in the environment, never on the command line;
 * RPC and metrics bind `127.0.0.1`. Rundler keeps 64 blocks of chain history, so a chain shorter than 100 blocks is
 * mined up to block 100 before it starts. With `onRevert: "restart"` it keeps 16, since a revert restarts it: each
 * start loads the history over one new connection per request.
 *
 * **Gotchas**
 *
 * Rundler checks validity windows against the wall clock, not the chain's, and has no option to change it: an
 * operation whose window is set on devnet's chain time can be refused with "User Operation expired or has an invalid
 * time range". Alto with `timeSource: "chain"` has no such limit.
 *
 * In safe mode, Rundler 0.11 accepts a `CREATE2` during deployment only from the factory named in the operation. A
 * Kernel 3.3 account deploys through ZeroDev's FactoryStaker, which calls Kernel's factory, which runs the `CREATE2`,
 * so its first operation is refused with "account uses banned opcode: CREATE2". `safeMode: false` lands it.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Redacted from "effect/Redacted"

/**
 * How Rundler runs.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Options {
  /** The only supported version in this release. */
  readonly version?: "0.11.0" | undefined
  /** A Rundler binary to use instead of `DEVNET_RUNDLER_BINARY` or the download. */
  readonly binary?: { readonly path: string } | undefined
  /**
   * `"binary"` (default) runs the binary as a local process; `"docker"` runs the pinned image, through
   * `Container.layerSidecar` and the `Docker` service, reaching the chain from the container.
   */
  readonly runtime?: "binary" | "docker" | undefined
  /** ERC-7562 validation (`true` by default; anvil 1.10's JS tracer runs it). `false` passes `--unsafe`. */
  readonly safeMode?: boolean | undefined
  /**
   * After the devnet reverts: `"clear"` (default) clears their pools and puts each signer's nonce back where Rundler
   * expects it; `"restart"` starts new Rundlers. Either restarts a Rundler that the revert takes back more blocks than
   * its history.
   */
  readonly onRevert?: "restart" | "clear" | undefined
  /** The gas limit Rundler allows a verification; 10,000,000 by default. */
  readonly maxVerificationGas?: bigint | undefined
  /** `RUST_LOG`; `"info"` by default. */
  readonly logLevel?: "error" | "warn" | "info" | "debug" | "trace" | undefined
  /** Extra arguments, appended after devnet's; one that repeats a generated flag is refused. */
  readonly extraArgs?: ReadonlyArray<string> | undefined
}

/**
 * What `args` builds Rundler's command line from.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface ArgsInput {
  readonly nodeUrl: string
  /** Rundler's names, such as `"v0.7"`. */
  readonly entryPoints: ReadonlyArray<string>
  readonly rpcPort: number
  readonly metricsPort: number
  /** The address RPC and metrics bind; `127.0.0.1` by default, `0.0.0.0` inside a container. */
  readonly host?: string | undefined
  readonly options: Options
}

/**
 * The flags devnet generates, which `extraArgs` may not repeat.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const generatedFlags: ReadonlyArray<string> = [
  "--network",
  "--node_http",
  "--enabled_entry_points",
  "--rpc.host",
  "--rpc.port",
  "--rpc.api",
  "--metrics.host",
  "--metrics.port",
  "--max_verification_gas",
  "--unsafe"
]

/**
 * Rundler's command line: the `node` command on the `dev` network, RPC (with the debug namespace) and metrics on
 * `127.0.0.1`, then `extraArgs`. Fails on an extra argument that repeats a generated flag.
 *
 * **Example** (One EntryPoint)
 *
 * ```ts import.meta.vitest
 * import { Rundler } from "devnet/effect"
 *
 * const args = Rundler.args({
 *   nodeUrl: "http://127.0.0.1:8545",
 *   entryPoints: ["v0.7"],
 *   rpcPort: 3000,
 *   metricsPort: 3001,
 *   options: { safeMode: false }
 * })
 * args.includes("--unsafe") // => true
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const args = (input: ArgsInput): ReadonlyArray<string> => {
  const extra = input.options.extraArgs ?? []
  const repeated = extra.filter((arg) => generatedFlags.includes(arg.split("=")[0]!))
  if (repeated.length > 0) throw new Error(`rundler: extraArgs repeat flags devnet sets: ${repeated.join(", ")}`)
  return [
    "node",
    "--network",
    "dev",
    "--node_http",
    input.nodeUrl,
    "--enabled_entry_points",
    input.entryPoints.join(","),
    "--rpc.host",
    input.host ?? "127.0.0.1",
    "--rpc.port",
    String(input.rpcPort),
    "--rpc.api",
    "eth,rundler,debug",
    "--metrics.host",
    input.host ?? "127.0.0.1",
    "--metrics.port",
    String(input.metricsPort),
    "--max_verification_gas",
    String(input.options.maxVerificationGas ?? BigInt(10_000_000)),
    ...(input.options.safeMode === false ? ["--unsafe"] : []),
    ...extra
  ]
}

/**
 * Rundler's environment: the chain id (Rundler has no flag for it), the signer keys (one per EntryPoint), redacted,
 * and `RUST_LOG`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const env = (input: {
  readonly chainId: number
  readonly signerKeys: ReadonlyArray<Redacted.Redacted<string>>
  readonly options: Options
}): Readonly<Record<string, string | Redacted.Redacted<string>>> => ({
  CHAIN_ID: String(input.chainId),
  SIGNER_PRIVATE_KEYS: Redacted.make(input.signerKeys.map(Redacted.value).join(",")),
  RUST_LOG: input.options.logLevel ?? "info"
})
