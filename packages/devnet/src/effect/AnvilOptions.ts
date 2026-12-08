/**
 * Typed options for every flag of anvil 1.10.1.
 *
 * The 80 options of anvil are grouped (`server`, `accounts`, `chain`, `mining`, `fork`, `state`, `evm`, `network`,
 * `tempo`, `base`, `logging`), use the units of `Units`, and model mutually exclusive flags as unions, so a
 * combination anvil would reject does not type-check. `validate` checks what types cannot express and reports it as
 * `InvalidConfig` naming the field, so an anvil argument error never reaches the user. `extraArgs` and `env` pass
 * anything else through.
 *
 * @stability unstable
 * @since 0.0.1
 */
import type { NonEmptyReadonlyArray } from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import type { Address, Hex } from "viem"

import * as DevnetError from "./DevnetError.ts"
import { feePayerProblem } from "./internal/tempoOptions.ts"
import type { Ether, Millis, Seconds, Wei } from "./Units.ts"

/**
 * The execution family anvil emulates: `--network <family>`, or `--celo`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Network = "ethereum" | "optimism" | "base" | "tempo" | "monad" | "celo"

/**
 * The HTTP and IPC server, threads and the Foundry profile.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface ServerOptions {
  /** `--port`: `0` binds a free port, which devnet reads back. */
  readonly port?: number | undefined
  /** `--host`: one or more addresses. Never set through `env.ANVIL_IP_ADDR`. */
  readonly host?: string | NonEmptyReadonlyArray<string> | undefined
  /** `--allow-origin <origin>`, or `--no-cors` for `"disabled"`. */
  readonly cors?: { readonly allowOrigin: string } | "disabled" | undefined
  /** `--no-request-size-limit`: lifts the 2 MB request limit. */
  readonly noRequestSizeLimit?: boolean | undefined
  /** `--ipc`: `true` serves on the default path. */
  readonly ipc?: boolean | string | undefined
  /** `--cache-path`: the directory of persisted states. */
  readonly cachePath?: string | undefined
  /** `--config-out`: a JSON file with the dev accounts and their keys. */
  readonly configOut?: string | undefined
  /** `--threads`: `0` uses every core. */
  readonly threads?: number | undefined
  /** `--profile`: the `foundry.toml` profile that resolves fork URL aliases. */
  readonly profile?: string | undefined
}

/**
 * Where dev account keys come from: a phrase, a random phrase of a given length, or a seed.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Mnemonic =
  | { readonly phrase: string | Redacted.Redacted<string> }
  | { readonly random: true | 12 | 15 | 18 | 21 | 24 }
  | { readonly seed: bigint }

/**
 * Dev accounts.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AccountsOptions {
  /** `--accounts`. */
  readonly count?: number | undefined
  /** `--balance`: whole ether per account. */
  readonly balance?: Ether | undefined
  /** `--mnemonic`, `--mnemonic-random` or `--mnemonic-seed-unsafe`. */
  readonly mnemonic?: Mnemonic | undefined
  /** `--derivation-path`: the prefix; the account index is appended. */
  readonly derivationPath?: string | undefined
  /** `--fund-accounts`: extra addresses funded at genesis, in whole ether. */
  readonly fund?: Readonly<Record<Address, Ether>> | undefined
  /** `--auto-impersonate`: every sender is unlocked. */
  readonly autoImpersonate?: boolean | undefined
}

/**
 * Chain identity and genesis.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface ChainOptions {
  /** `--chain-id`. */
  readonly id?: number | undefined
  /** `--hardfork`, as `namespace:name`; `latest` is never valid. */
  readonly hardfork?: string | undefined
  /** `--init`: a genesis file, which must exist. */
  readonly genesis?: string | undefined
  /** `--timestamp`: the genesis timestamp in seconds. */
  readonly genesisTimestamp?: bigint | undefined
  /** `--number`: the genesis block number. */
  readonly genesisNumber?: bigint | undefined
  /** `--slots-in-an-epoch`: depth of the `safe` and `finalized` tags. */
  readonly slotsInAnEpoch?: number | undefined
}

interface MiningCommon {
  /** `--order`. */
  readonly order?: "fees" | "fifo" | undefined
  /** `--max-transactions`: per block. */
  readonly maxTransactions?: number | undefined
}

/**
 * How blocks are mined. `coalesce` (automine that groups transactions arriving within `window`) is devnet's
 * default; `auto` mines one block per transaction, `manual` only on request, `interval` on a timer.
 *
 * **Gotchas**
 *
 * Coalescing is best-effort: a burst sent at once usually lands in one block, but under heavy load it can span two.
 * A test that asserts exact block contents uses `manual` and mines when it is ready.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Mining =
  | MiningCommon & {
    readonly mode?: "coalesce" | undefined
    /** `--transaction-coalescing-window`. */
    readonly window?: Millis | undefined
    readonly blockTime?: undefined
    readonly mixed?: undefined
  }
  | MiningCommon & {
    readonly mode: "auto" | "manual"
    readonly window?: undefined
    readonly blockTime?: undefined
    readonly mixed?: undefined
  }
  | MiningCommon & {
    readonly mode: "interval"
    /** `--block-time`. */
    readonly blockTime: Seconds
    /** `--mixed-mining`: also mine on every transaction. */
    readonly mixed?: boolean | undefined
    readonly window?: undefined
  }

interface ForkCommon {
  /** `--fork-url`: several URLs are used round-robin. */
  readonly url: string | Redacted.Redacted<string> | NonEmptyReadonlyArray<string | Redacted.Redacted<string>>
  /** `--fork-header`: one `Name: value` per header. */
  readonly headers?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
  /** `--timeout`: per upstream request. */
  readonly timeout?: Millis | undefined
  /** `--retries`. */
  readonly retries?: number | undefined
  /** `--fork-retry-backoff`. */
  readonly retryBackoff?: Millis | undefined
  /** `--compute-units-per-second`, or `--no-rate-limit` for `"disabled"`. */
  readonly rateLimit?: number | "disabled" | undefined
  /** `--no-storage-caching`. */
  readonly noStorageCaching?: boolean | undefined
  /** `--fork-state-by-number`. */
  readonly stateByNumber?: boolean | undefined
  /** `--no-fork-node-info`. */
  readonly noNodeInfo?: boolean | undefined
  /** `--no-bal`. */
  readonly noBal?: boolean | undefined
}

/**
 * Forking a live chain: at a block (negative counts back from the latest), after a transaction, or at the latest
 * block. `chainId` skips asking the upstream and needs a block number.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type ForkOptions =
  | ForkCommon & {
    /** `--fork-block-number`. */
    readonly blockNumber?: bigint | undefined
    readonly chainId?: undefined
    readonly transactionHash?: undefined
  }
  | ForkCommon & {
    readonly blockNumber: bigint
    /** `--fork-chain-id`: offline start from the local cache. */
    readonly chainId: number
    readonly transactionHash?: undefined
  }
  | ForkCommon & {
    /** `--fork-transaction-hash`. */
    readonly transactionHash: Hex
    readonly blockNumber?: undefined
    readonly chainId?: undefined
  }

interface StateCommon {
  /** `--state-interval`: whole seconds between dumps. */
  readonly interval?: Seconds | undefined
  /** `--preserve-historical-states`. */
  readonly preserveHistorical?: boolean | undefined
  /** `--transaction-block-keeper`. */
  readonly transactionBlockKeeper?: number | undefined
}

type StateFiles =
  | {
    /** `--state`: load the file if it exists, dump on exit. */
    readonly path: string
    readonly load?: undefined
    readonly dump?: undefined
  }
  | {
    readonly path?: undefined
    /** `--load-state`: the file must exist and be plain JSON. */
    readonly load?: string | undefined
    /** `--dump-state`. */
    readonly dump?: string | undefined
  }

type StateHistory =
  | {
    /** `--prune-history`, optionally keeping `n` states in memory. */
    readonly pruneHistory?: true | number | undefined
    readonly maxPersistedStates?: undefined
  }
  | {
    readonly pruneHistory?: undefined
    /** `--max-persisted-states`. */
    readonly maxPersistedStates: number
  }

/**
 * Loading, dumping and keeping chain state.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type StateOptions = StateCommon & StateFiles & StateHistory

/**
 * Gas, fees and execution limits.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface EvmOptions {
  /** `--gas-limit`, or `--disable-block-gas-limit` for `"disabled"`. */
  readonly gasLimit?: bigint | "disabled" | undefined
  /** `--enable-tx-gas-limit`: the EIP-7825 transaction cap. */
  readonly txGasLimit?: boolean | undefined
  /** `--gas-price`. */
  readonly gasPrice?: Wei | undefined
  /** `--block-base-fee-per-gas`. */
  readonly baseFee?: Wei | undefined
  /** `--disable-min-priority-fee`. */
  readonly disableMinPriorityFee?: boolean | undefined
  /** `--code-size-limit` in bytes, or `--disable-code-size-limit` for `"disabled"`. */
  readonly codeSizeLimit?: number | "disabled" | undefined
  /** `--memory-limit`: bytes per execution. */
  readonly memoryLimit?: bigint | undefined
  /** `--steps-tracing`. */
  readonly stepsTracing?: boolean | undefined
  /** `--disable-default-create2-deployer`. */
  readonly disableCreate2Deployer?: boolean | undefined
  /** `--disable-pool-balance-checks`. */
  readonly disablePoolBalanceChecks?: boolean | undefined
}

/**
 * Tempo network options; valid on Tempo only.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface TempoOptions {
  /**
   * `--tempo.fee-payer`: a dev account, by address or by index (`{ account: 3 }`); anvil co-signs sponsored
   * transactions with its key. The last dev account by default.
   */
  readonly feePayer?: Address | { readonly account: number } | undefined
  /** `--tempo.epoch-length`: blocks per consensus epoch, not zero. */
  readonly epochLength?: number | undefined
  /** `--tempo.consensus-seed`: 32 bytes of hex. */
  readonly consensusSeed?: Hex | Redacted.Redacted<Hex> | undefined
}

/**
 * Base network options; valid on Base with a release build of anvil only.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface BaseOptions {
  /** `--base-activation-admin`. */
  readonly activationAdmin?: Address | undefined
}

/**
 * anvil's own log output.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface LoggingOptions {
  /** `-v` repeated. */
  readonly verbosity?: 0 | 1 | 2 | 3 | 4 | 5 | undefined
  /** `--quiet`: hides the line devnet reads the port from, so it needs a fixed port. */
  readonly quiet?: boolean | undefined
  /** `--json` or `--md`; `--json` takes no `color` and no `quiet`. */
  readonly format?: "json" | "markdown" | undefined
  /** `--color`. */
  readonly color?: "auto" | "always" | "never" | undefined
  /** `--print-traces`. */
  readonly printTraces?: boolean | undefined
  /** `--disable-console-log`. */
  readonly disableConsoleLog?: boolean | undefined
}

/**
 * Every option of anvil 1.10.1, grouped.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface AnvilOptions {
  readonly server?: ServerOptions | undefined
  readonly accounts?: AccountsOptions | undefined
  readonly chain?: ChainOptions | undefined
  readonly mining?: Mining | undefined
  readonly fork?: ForkOptions | undefined
  readonly state?: StateOptions | undefined
  readonly evm?: EvmOptions | undefined
  /** Normally set by the chain's family, which it must agree with. */
  readonly network?: Network | undefined
  readonly tempo?: TempoOptions | undefined
  readonly base?: BaseOptions | undefined
  readonly logging?: LoggingOptions | undefined
  /** Appended after the generated flags. A flag devnet already emits, in any spelling, is rejected. */
  readonly extraArgs?: ReadonlyArray<string> | undefined
  /** Added to anvil's environment, such as `RUST_LOG`. `ANVIL_IP_ADDR` is rejected: use `server.host`. */
  readonly env?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
}

/**
 * The path of an option within `AnvilOptions`, as the flag table names it.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type FieldPath =
  | `server.${keyof ServerOptions & string}`
  | `accounts.${keyof AccountsOptions & string}`
  | `chain.${keyof ChainOptions & string}`
  | "mining.mode"
  | "mining.window"
  | "mining.blockTime"
  | "mining.mixed"
  | `mining.${keyof MiningCommon & string}`
  | "fork.blockNumber"
  | "fork.chainId"
  | "fork.transactionHash"
  | `fork.${keyof ForkCommon & string}`
  | "state.path"
  | "state.load"
  | "state.dump"
  | "state.pruneHistory"
  | "state.maxPersistedStates"
  | `state.${keyof StateCommon & string}`
  | `evm.${keyof EvmOptions & string}`
  | "network"
  | `tempo.${keyof TempoOptions & string}`
  | `base.${keyof BaseOptions & string}`
  | `logging.${keyof LoggingOptions & string}`

const invalid = (path: string, description: string) =>
  Result.fail(
    new DevnetError.DevnetError({
      module: "AnvilOptions",
      method: "validate",
      reason: new DevnetError.InvalidConfig({ path: `anvil.${path}`, description })
    })
  )

const isWhole = (value: number) => Number.isInteger(value) && value >= 0

const reveal = <A extends string>(value: A | Redacted.Redacted<A>): A =>
  Redacted.isRedacted(value) ? Redacted.value(value) : value

/**
 * Checks the constraints of options that types cannot express, such as whole-second intervals, values anvil
 * stores in 64 bits, and flags that only work on one network or need another flag.
 *
 * **Details**
 *
 * The first problem found fails with `InvalidConfig`, whose `path` names the option (`anvil.state.interval`). The
 * flags devnet generates and `extraArgs` are checked when the command line is built.
 *
 * **Example** (Rejecting a fractional dump interval)
 *
 * ```ts import.meta.vitest
 * import { Result } from "effect"
 * import { AnvilOptions, Units } from "devnet/effect"
 *
 * const result = AnvilOptions.validate({ state: { path: "state.json", interval: Units.Seconds(1.5) } })
 * Result.isFailure(result) // => true
 * ```
 *
 * @stability unstable
 * @category validation
 * @since 0.0.1
 */
export const validate = (options: AnvilOptions): Result.Result<AnvilOptions, DevnetError.DevnetError> => {
  const { chain, evm, fork, logging, mining, server, state, tempo } = options
  const network = options.network ?? "ethereum"

  if (server?.port !== undefined && (!Number.isInteger(server.port) || server.port < 0 || server.port > 65535)) {
    return invalid("server.port", `${server.port} is not a port from 0 to 65535`)
  }
  if (server?.threads !== undefined && !isWhole(server.threads)) {
    return invalid("server.threads", `${server.threads} is not a whole number of threads`)
  }
  if (options.env !== undefined && "ANVIL_IP_ADDR" in options.env) {
    return invalid("env.ANVIL_IP_ADDR", "set server.host instead; devnet must know the address it reads back")
  }
  if (state?.interval !== undefined && !Number.isInteger(state.interval)) {
    return invalid("state.interval", `${state.interval} is not a whole number of seconds`)
  }
  if (mining?.mode === "interval" && !(mining.blockTime > 0)) {
    return invalid("mining.blockTime", "must be greater than 0 seconds")
  }
  if (logging?.verbosity !== undefined && !(isWhole(logging.verbosity) && logging.verbosity <= 5)) {
    return invalid("logging.verbosity", `${logging.verbosity} is not a level from 0 to 5`)
  }
  if (tempo?.consensusSeed !== undefined && !/^0x[0-9a-fA-F]{64}$/.test(reveal(tempo.consensusSeed))) {
    return invalid("tempo.consensusSeed", "must be 32 bytes of hex")
  }
  if (tempo?.epochLength !== undefined && !(Number.isInteger(tempo.epochLength) && tempo.epochLength > 0)) {
    return invalid("tempo.epochLength", "must be a whole number of blocks greater than 0")
  }
  if (tempo?.feePayer !== undefined) {
    const problem = feePayerProblem(tempo.feePayer, options.accounts)
    if (problem !== undefined) return invalid("tempo.feePayer", problem)
  }
  if (tempo !== undefined && network !== "tempo") {
    return invalid("tempo", `Tempo options need the tempo network, not ${network}`)
  }
  if (options.base?.activationAdmin !== undefined && network !== "base") {
    return invalid("base.activationAdmin", `needs the base network, not ${network}`)
  }
  if (chain?.hardfork !== undefined && /(^|:)latest$/i.test(chain.hardfork)) {
    return invalid("chain.hardfork", "anvil rejects \"latest\"; name the hardfork, or use \"mainnet\"")
  }
  if (chain?.genesis !== undefined) {
    const conflict = state?.path !== undefined
      ? "state.path"
      : state?.load !== undefined
      ? "state.load"
      : state?.dump !== undefined
      ? "state.dump"
      : state?.preserveHistorical === true
      ? "state.preserveHistorical"
      : undefined
    if (conflict !== undefined) return invalid("chain.genesis", `cannot be combined with anvil.${conflict}`)
  }
  if (fork?.chainId !== undefined && fork.blockNumber === undefined) {
    return invalid("fork.chainId", "needs fork.blockNumber, since the offline start reads that block from the cache")
  }
  if (Predicate.isNumber(evm?.codeSizeLimit) && !isWhole(evm.codeSizeLimit)) {
    return invalid("evm.codeSizeLimit", `${evm.codeSizeLimit} is not a whole number of bytes`)
  }
  if (logging?.format === "json" && logging.color !== undefined) {
    return invalid("logging.color", "anvil rejects --color with --json")
  }
  if (logging?.format === "json" && logging.quiet === true) {
    return invalid("logging.quiet", "anvil rejects --quiet with --json")
  }
  if ((logging?.quiet === true || logging?.format !== undefined) && (server?.port === undefined || server.port === 0)) {
    return invalid(
      logging.quiet === true ? "logging.quiet" : "logging.format",
      "hides the line devnet reads the bound port from; set a fixed server.port"
    )
  }
  return Result.succeed(options)
}
