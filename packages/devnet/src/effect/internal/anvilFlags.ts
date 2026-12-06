/**
 * @since 0.0.1
 */
import type { FieldPath } from "../AnvilOptions.ts"

// Data only, with type imports only: `node scripts/bin.ts anvil-flags` loads this file directly to check it
// against `anvil --markdown-help`. Sources: anvil 1.10.1 `--markdown-help` (headings, short forms, visible
// aliases, possible and default values) and `crates/anvil/src/cmd.rs` at v1.10.1 (hidden aliases, requires,
// conflicts, feature gates).

/**
 * How a flag takes its value: `flag` is a bare switch, `value` takes one value, `optional-value` may take one,
 * `repeat` is given once per value, `count` is repeated (`-vvv`), `multi` takes several values after one flag.
 *
 * @internal
 */
export type Arity = "flag" | "value" | "optional-value" | "repeat" | "count" | "multi"

/**
 * The help section a visible flag is listed under.
 *
 * @internal
 */
export type Heading =
  | "Display options"
  | "EVM options"
  | "Environment config"
  | "Fork config"
  | "Networks"
  | "Options"
  | "Server options"

/**
 * One anvil option.
 *
 * @internal
 */
export interface FlagSpec {
  readonly flag: `--${string}`
  readonly short: `-${string}` | undefined
  /** Aliases `--help` shows. */
  readonly aliases: ReadonlyArray<`--${string}`>
  /** Aliases anvil accepts but does not show. */
  readonly hiddenAliases: ReadonlyArray<`--${string}`>
  readonly field: FieldPath
  /** `undefined` for hidden flags. */
  readonly heading: Heading | undefined
  readonly arity: Arity
  /** The help's "Possible values". */
  readonly values: ReadonlyArray<string> | undefined
  /** The help's "Default value". */
  readonly default: string | undefined
  readonly requires: ReadonlyArray<`--${string}`>
  readonly conflicts: ReadonlyArray<`--${string}`>
  readonly hidden: boolean
  readonly deprecated: boolean
  /** The cargo feature the flag needs; release builds have every feature. */
  readonly feature: "base" | "monad" | "optimism" | undefined
}

type Overrides = Partial<Omit<FlagSpec, "flag" | "field" | "heading" | "arity">>

const flag = (
  name: `--${string}`,
  field: FieldPath,
  heading: Heading | undefined,
  arity: Arity,
  overrides: Overrides = {}
): FlagSpec => ({
  flag: name,
  short: undefined,
  aliases: [],
  hiddenAliases: [],
  field,
  heading,
  arity,
  values: undefined,
  default: undefined,
  requires: [],
  conflicts: [],
  hidden: false,
  deprecated: false,
  feature: undefined,
  ...overrides
})

const forkOnly = { requires: ["--fork-url"] } as const

/**
 * Every option of anvil 1.10.1, in the order devnet emits them.
 *
 * @internal
 */
export const anvilFlags: {
  readonly version: string
  readonly commit: string
  readonly flags: ReadonlyArray<FlagSpec>
} = {
  version: "1.10.1",
  commit: "7c15a1dd0c",
  flags: [
    // Server
    flag("--port", "server.port", "Options", "value", { short: "-p", default: "8545" }),
    flag("--host", "server.host", "Server options", "value", { default: "127.0.0.1" }),
    flag("--allow-origin", "server.cors", "Server options", "value", { default: "*", conflicts: ["--no-cors"] }),
    flag("--no-cors", "server.cors", "Server options", "flag", { conflicts: ["--allow-origin"] }),
    flag("--no-request-size-limit", "server.noRequestSizeLimit", "Server options", "flag"),
    flag("--ipc", "server.ipc", "Options", "optional-value", { aliases: ["--ipcpath"] }),
    flag("--cache-path", "server.cachePath", "Server options", "value"),
    flag("--config-out", "server.configOut", "Options", "value"),
    flag("--threads", "server.threads", "Options", "value", { short: "-j", aliases: ["--jobs"] }),
    flag("--profile", "server.profile", "Options", "value"),
    // Accounts
    flag("--accounts", "accounts.count", "Options", "value", { short: "-a", default: "10" }),
    flag("--balance", "accounts.balance", "Options", "value", { default: "10000" }),
    flag("--mnemonic", "accounts.mnemonic", "Options", "value", {
      short: "-m",
      conflicts: ["--mnemonic-random", "--mnemonic-seed-unsafe"]
    }),
    flag("--mnemonic-random", "accounts.mnemonic", "Options", "optional-value", {
      conflicts: ["--mnemonic", "--mnemonic-seed-unsafe"]
    }),
    flag("--mnemonic-seed-unsafe", "accounts.mnemonic", "Options", "value", {
      conflicts: ["--mnemonic", "--mnemonic-random"]
    }),
    flag("--derivation-path", "accounts.derivationPath", "Options", "value"),
    flag("--fund-accounts", "accounts.fund", "Options", "multi"),
    flag("--auto-impersonate", "accounts.autoImpersonate", "EVM options", "flag", { aliases: ["--auto-unlock"] }),
    // Chain
    flag("--chain-id", "chain.id", "Environment config", "value", { hiddenAliases: ["--chain"] }),
    flag("--hardfork", "chain.hardfork", "Options", "value"),
    flag("--init", "chain.genesis", "Options", "value", {
      conflicts: ["--state", "--load-state", "--dump-state", "--preserve-historical-states"]
    }),
    flag("--timestamp", "chain.genesisTimestamp", "Options", "value"),
    flag("--number", "chain.genesisNumber", "Options", "value"),
    flag("--slots-in-an-epoch", "chain.slotsInAnEpoch", "Options", "value", { default: "32" }),
    // Mining
    flag("--block-time", "mining.blockTime", "Options", "value", {
      short: "-b",
      aliases: ["--blockTime"],
      conflicts: ["--no-mining"]
    }),
    flag("--no-mining", "mining.mode", "Options", "flag", { aliases: ["--no-mine"], conflicts: ["--block-time"] }),
    flag("--mixed-mining", "mining.mixed", "Options", "flag", { requires: ["--block-time"] }),
    flag("--transaction-coalescing-window", "mining.window", "Options", "value", { default: "0" }),
    flag("--order", "mining.order", "Options", "value", { default: "fees" }),
    flag("--max-transactions", "mining.maxTransactions", "Options", "value"),
    // Fork
    flag("--fork-url", "fork.url", "Fork config", "repeat", { short: "-f", aliases: ["--rpc-url"] }),
    flag("--fork-block-number", "fork.blockNumber", "Fork config", "value", forkOnly),
    flag("--fork-transaction-hash", "fork.transactionHash", "Fork config", "value", {
      ...forkOnly,
      conflicts: ["--fork-block-number"]
    }),
    flag("--fork-chain-id", "fork.chainId", "Fork config", "value", {
      requires: ["--fork-url", "--fork-block-number"]
    }),
    flag("--fork-header", "fork.headers", "Fork config", "repeat", forkOnly),
    flag("--timeout", "fork.timeout", "Fork config", "value", forkOnly),
    flag("--retries", "fork.retries", "Fork config", "value", forkOnly),
    flag("--fork-retry-backoff", "fork.retryBackoff", "Fork config", "value", forkOnly),
    flag("--compute-units-per-second", "fork.rateLimit", "Fork config", "value", {
      ...forkOnly,
      hiddenAliases: ["--cups"]
    }),
    flag("--no-rate-limit", "fork.rateLimit", "Fork config", "flag", { ...forkOnly, aliases: ["--no-rpc-rate-limit"] }),
    flag("--no-storage-caching", "fork.noStorageCaching", "Fork config", "flag", forkOnly),
    flag("--fork-state-by-number", "fork.stateByNumber", "Fork config", "flag", forkOnly),
    flag("--no-fork-node-info", "fork.noNodeInfo", "Fork config", "flag", forkOnly),
    flag("--no-bal", "fork.noBal", "Fork config", "flag"),
    // State
    flag("--state", "state.path", "Options", "value", { conflicts: ["--init", "--load-state", "--dump-state"] }),
    flag("--load-state", "state.load", "Options", "value", { conflicts: ["--init"] }),
    flag("--dump-state", "state.dump", "Options", "value", { conflicts: ["--init"] }),
    flag("--state-interval", "state.interval", "Options", "value", { short: "-s" }),
    flag("--preserve-historical-states", "state.preserveHistorical", "Options", "flag", {
      default: "false",
      conflicts: ["--init"]
    }),
    flag("--prune-history", "state.pruneHistory", "Options", "optional-value", {
      conflicts: ["--max-persisted-states"]
    }),
    flag("--max-persisted-states", "state.maxPersistedStates", "Options", "value", { conflicts: ["--prune-history"] }),
    flag("--transaction-block-keeper", "state.transactionBlockKeeper", "Options", "value"),
    // EVM
    flag("--gas-limit", "evm.gasLimit", "Environment config", "value", {
      hiddenAliases: ["--block-gas-limit"],
      conflicts: ["--disable-block-gas-limit"]
    }),
    flag("--disable-block-gas-limit", "evm.gasLimit", "Environment config", "flag", {
      hiddenAliases: ["--disable-gas-limit"],
      conflicts: ["--gas-limit"]
    }),
    flag("--enable-tx-gas-limit", "evm.txGasLimit", "Environment config", "flag", { aliases: ["--tx-gas-limit"] }),
    flag("--gas-price", "evm.gasPrice", "Environment config", "value"),
    flag("--block-base-fee-per-gas", "evm.baseFee", "Environment config", "value", { aliases: ["--base-fee"] }),
    flag("--disable-min-priority-fee", "evm.disableMinPriorityFee", "Environment config", "flag", {
      aliases: ["--no-priority-fee"]
    }),
    flag("--code-size-limit", "evm.codeSizeLimit", "Environment config", "value", {
      conflicts: ["--disable-code-size-limit"]
    }),
    flag("--disable-code-size-limit", "evm.codeSizeLimit", "Environment config", "flag", {
      conflicts: ["--code-size-limit"]
    }),
    flag("--memory-limit", "evm.memoryLimit", "EVM options", "value"),
    flag("--steps-tracing", "evm.stepsTracing", "EVM options", "flag", { aliases: ["--tracing"] }),
    flag("--disable-default-create2-deployer", "evm.disableCreate2Deployer", "EVM options", "flag", {
      aliases: ["--no-create2"]
    }),
    flag("--disable-pool-balance-checks", "evm.disablePoolBalanceChecks", "EVM options", "flag"),
    // Network
    flag("--network", "network", "Networks", "value", {
      short: "-n",
      values: ["ethereum", "base", "optimism", "tempo", "monad"],
      conflicts: ["--celo", "--optimism", "--tempo", "--monad"]
    }),
    flag("--celo", "network", "Networks", "flag", { conflicts: ["--network", "--tempo"] }),
    flag("--optimism", "network", undefined, "flag", {
      hidden: true,
      deprecated: true,
      feature: "optimism",
      conflicts: ["--network"]
    }),
    flag("--tempo", "network", undefined, "flag", { hidden: true, deprecated: true, conflicts: ["--network"] }),
    flag("--monad", "network", undefined, "flag", {
      hidden: true,
      deprecated: true,
      feature: "monad",
      conflicts: ["--network"]
    }),
    flag("--tempo.fee-payer", "tempo.feePayer", "Options", "value"),
    flag("--tempo.epoch-length", "tempo.epochLength", "Options", "value"),
    flag("--tempo.consensus-seed", "tempo.consensusSeed", "Options", "value"),
    flag("--base-activation-admin", "base.activationAdmin", "Options", "value", { feature: "base" }),
    // Logging
    flag("--verbosity", "logging.verbosity", "Display options", "count", { short: "-v", conflicts: ["--quiet"] }),
    flag("--quiet", "logging.quiet", "Display options", "flag", { short: "-q", hiddenAliases: ["--silent"] }),
    flag("--json", "logging.format", "Display options", "flag", {
      hiddenAliases: ["--format-json"],
      conflicts: ["--md"]
    }),
    flag("--md", "logging.format", "Display options", "flag", { hiddenAliases: ["--markdown"], conflicts: ["--json"] }),
    flag("--color", "logging.color", "Display options", "value", { values: ["auto", "always", "never"] }),
    flag("--print-traces", "logging.printTraces", "EVM options", "flag", { aliases: ["--enable-trace-printing"] }),
    flag("--disable-console-log", "logging.disableConsoleLog", "EVM options", "flag", {
      aliases: ["--no-console-log"]
    })
  ]
}
