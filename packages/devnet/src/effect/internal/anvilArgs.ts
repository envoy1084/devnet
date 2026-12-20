/**
 * @since 0.0.1
 */
import * as Predicate from "effect/Predicate"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"

import type * as Anvil from "../Anvil.ts"
import type { AnvilOptions, FieldPath } from "../AnvilOptions.ts"
import * as AnvilOptionsModule from "../AnvilOptions.ts"
import * as DevnetError from "../DevnetError.ts"
import * as Hardfork from "../Hardfork.ts"
import * as Redaction from "../Redaction.ts"
import type * as Source from "../Source.ts"
import { Millis, Wei } from "../Units.ts"
import { anvilFlags, type FlagSpec } from "./anvilFlags.ts"
import { feePayerAddress } from "./tempoOptions.ts"

type Token = string | Redacted.Redacted<string>

// `Array.isArray` does not narrow a readonly array, so the single-URL forms are matched instead.
const forkUrls = (fork: AnvilOptions["fork"]): ReadonlyArray<Token> => {
  const url = fork?.url
  if (url === undefined) return []
  return Predicate.isString(url) || Redacted.isRedacted(url) ? [url] : url
}

const failure = (reason: DevnetError.Reason) =>
  Result.fail(new DevnetError.DevnetError({ module: "Anvil", method: "toArgs", reason }))

const invalid = (path: string, description: string) => failure(new DevnetError.InvalidConfig({ path, description }))

const text = (value: number | bigint | string) => String(value)

/** The genesis timestamp of fresh chains: 2026-01-01T00:00:00Z. */
export const genesisTimestamp = BigInt(1_767_225_600)

/**
 * The depth of the `safe` and `finalized` tags in slots (anvil's default is 32 and 64 blocks). A loaded state keeps
 * only its head, so a tag that deep names a missing block, returns `null` and stalls indexers that wait for it; at 0
 * both tags name the latest block on every chain.
 */
export const slotsInAnEpoch = 0

/**
 * The coalescing window of devnet's default mining mode. Measured on anvil 1.10.1: without a window a
 * 30-transaction burst spreads over 5 to 9 blocks; with one it almost always lands in one. It is best-effort: on a
 * saturated machine a burst can still arrive over more than the window (seen at 10 ms in a third of full test runs,
 * at 20 ms in a fifth), so a test that needs an exact block mines manually. Each mined block waits up to the window
 * (100 sequential writes: about 2.5 s at 20 ms).
 */
export const coalescingWindow = 20

/** Joins two option groups, the second winning field by field. */
const group = <A extends object>(low: A | undefined, high: A | undefined): A | undefined =>
  low === undefined ? high : high === undefined ? low : { ...low, ...high }

interface FromSource {
  readonly options: AnvilOptions
  readonly files: ReadonlyArray<{ readonly path: string; readonly contents: string }>
  readonly decompress: ReadonlyArray<{ readonly from: string; readonly to: string }>
}

const join = (directory: string, name: string) => `${directory.replace(/\/+$/, "")}/${name}`

const stateOptions = (
  source: Source.State,
  directory: string
): Result.Result<FromSource, DevnetError.DevnetError> => {
  const gzipped = source.path.endsWith(".gz")
  const plain = gzipped ? join(directory, "state.json") : source.path
  const decompress = gzipped ? [{ from: source.path, to: plain }] : []
  if (gzipped && source.persist !== "load") {
    return invalid("source.state", "a .json.gz state can only be loaded; anvil writes dumps as plain JSON")
  }
  const state: AnvilOptions["state"] = source.persist === "load"
    ? { load: plain }
    : source.persist === "loadAndDump"
    ? { path: plain }
    : { path: plain, interval: source.persist.interval }
  return Result.succeed({ options: { state }, files: [], decompress })
}

/** The options a source implies, the files to write and the states to decompress before the start. */
const sourceOptions = (
  source: Source.Source,
  directory: string
): Result.Result<FromSource, DevnetError.DevnetError> => {
  switch (source._tag) {
    case "Empty":
      return Result.succeed({
        options: { chain: { genesisTimestamp: source.timestamp ?? genesisTimestamp, genesisNumber: source.number } },
        files: [],
        decompress: []
      })
    case "Genesis": {
      if ("path" in source.genesis) {
        return Result.succeed({ options: { chain: { genesis: source.genesis.path } }, files: [], decompress: [] })
      }
      const path = join(directory, "genesis.json")
      return Result.succeed({
        options: { chain: { genesis: path } },
        files: [{ path, contents: JSON.stringify(source.genesis.json, null, 2) }],
        decompress: []
      })
    }
    case "State":
      return stateOptions(source, directory)
    case "Fork": {
      const urls = source.urls as unknown as readonly [Redacted.Redacted<string>, ...Array<Redacted.Redacted<string>>]
      const fork = {
        ...source.options,
        url: urls,
        headers: source.headers,
        ...(source.transactionHash !== undefined
          ? { transactionHash: source.transactionHash }
          : source.chainId !== undefined && source.blockNumber !== undefined
          ? { blockNumber: source.blockNumber, chainId: source.chainId }
          : { blockNumber: source.blockNumber })
      } as AnvilOptions["fork"]
      if (source.state === undefined) return Result.succeed({ options: { fork }, files: [], decompress: [] })
      return Result.map(stateOptions(source.state, directory), (state) => ({
        ...state,
        options: { ...state.options, fork }
      }))
    }
  }
}

// A user option that contradicts what the chain declares is an error that names both, never a silent override.
const conflicts = (config: Anvil.Config, user: AnvilOptions): Result.Result<void, DevnetError.DevnetError> => {
  const { family, source } = config
  if (user.network !== undefined && user.network !== family.network) {
    return invalid("anvil.network", `${user.network} contradicts the chain's family ${family.name} (${family.network})`)
  }
  if (user.fork !== undefined) {
    return invalid("anvil.fork", "set the chain's source with Source.fork instead")
  }
  const sourceState = source._tag === "State" || (source._tag === "Fork" && source.state !== undefined)
  if (sourceState && (user.state?.path !== undefined || user.state?.load !== undefined)) {
    return invalid("anvil.state", "the chain's source already loads a state")
  }
  if (source._tag === "Genesis" && user.chain?.genesis !== undefined) {
    return invalid("anvil.chain.genesis", "the chain's source already sets the genesis")
  }
  if (user.chain?.id !== undefined && config.chainId !== undefined && user.chain.id !== config.chainId) {
    return invalid("anvil.chain.id", `${user.chain.id} contradicts the chain's id ${config.chainId}`)
  }
  if (user.chain?.hardfork !== undefined && user.chain.hardfork !== config.hardfork) {
    return invalid(
      "anvil.chain.hardfork",
      `"${user.chain.hardfork}" contradicts the chain's hardfork "${config.hardfork}"`
    )
  }
  return Result.succeed(undefined)
}

const merge = (layers: ReadonlyArray<AnvilOptions>): AnvilOptions =>
  layers.reduce<AnvilOptions>((low, high) => ({
    server: group(low.server, high.server),
    accounts: group(low.accounts, high.accounts),
    chain: group(low.chain, high.chain),
    // A mining mode is one choice, not fields to combine.
    mining: high.mining ?? low.mining,
    fork: high.fork ?? low.fork,
    state: group(low.state, high.state) as AnvilOptions["state"],
    evm: group(low.evm, high.evm),
    network: high.network ?? low.network,
    tempo: group(low.tempo, high.tempo),
    base: group(low.base, high.base),
    logging: group(low.logging, high.logging),
    extraArgs: high.extraArgs ?? low.extraArgs,
    env: group(low.env, high.env)
  }), {})

type Render = (options: AnvilOptions, entry: FlagSpec) => ReadonlyArray<Token>

const value = (input: Token | number | bigint | undefined, entry: FlagSpec): ReadonlyArray<Token> =>
  input === undefined ? [] : [entry.flag, Predicate.isString(input) || Redacted.isRedacted(input) ? input : text(input)]

const when = (condition: boolean | undefined, entry: FlagSpec): ReadonlyArray<Token> =>
  condition === true ? [entry.flag] : []

const optional = (input: boolean | number | string | undefined, entry: FlagSpec): ReadonlyArray<Token> =>
  input === undefined || input === false ? [] : input === true ? [entry.flag] : [entry.flag, text(input)]

const coalescing = (mining: AnvilOptions["mining"]) =>
  mining === undefined || mining.mode === undefined || mining.mode === "coalesce" ? mining : undefined

/** How each flag is written from the merged options; walked in the flag table's order. */
const renderers: Readonly<Record<string, Render>> = {
  "--port": (o, e) => value(o.server?.port, e),
  "--host": (o, e) => value(Array.isArray(o.server?.host) ? o.server.host.join(",") : o.server?.host as string, e),
  "--allow-origin": (o, e) => value(Predicate.isObject(o.server?.cors) ? o.server.cors.allowOrigin : undefined, e),
  "--no-cors": (o, e) => when(o.server?.cors === "disabled", e),
  "--no-request-size-limit": (o, e) => when(o.server?.noRequestSizeLimit, e),
  "--ipc": (o, e) => optional(o.server?.ipc, e),
  "--cache-path": (o, e) => value(o.server?.cachePath, e),
  "--config-out": (o, e) => value(o.server?.configOut, e),
  "--threads": (o, e) => value(o.server?.threads, e),
  "--profile": (o, e) => value(o.server?.profile, e),
  "--accounts": (o, e) => value(o.accounts?.count, e),
  "--balance": (o, e) => value(o.accounts?.balance, e),
  "--mnemonic": (o, e) => {
    const mnemonic = o.accounts?.mnemonic
    return mnemonic !== undefined && "phrase" in mnemonic ? value(mnemonic.phrase, e) : []
  },
  "--mnemonic-random": (o, e) => {
    const mnemonic = o.accounts?.mnemonic
    return mnemonic !== undefined && "random" in mnemonic ? optional(mnemonic.random, e) : []
  },
  "--mnemonic-seed-unsafe": (o, e) => {
    const mnemonic = o.accounts?.mnemonic
    return mnemonic !== undefined && "seed" in mnemonic ? value(mnemonic.seed, e) : []
  },
  "--derivation-path": (o, e) => value(o.accounts?.derivationPath, e),
  "--fund-accounts": (o, e) => {
    const fund = Object.entries(o.accounts?.fund ?? {})
    return fund.length === 0 ? [] : [e.flag, ...fund.map(([address, ether]) => `${address}:${ether}`)]
  },
  "--auto-impersonate": (o, e) => when(o.accounts?.autoImpersonate, e),
  "--chain-id": (o, e) => value(o.chain?.id, e),
  "--hardfork": (o, e) => value(o.chain?.hardfork, e),
  "--init": (o, e) => value(o.chain?.genesis, e),
  "--timestamp": (o, e) => value(o.chain?.genesisTimestamp, e),
  "--number": (o, e) => value(o.chain?.genesisNumber, e),
  "--slots-in-an-epoch": (o, e) => value(o.chain?.slotsInAnEpoch, e),
  "--block-time": (o, e) => value(o.mining?.mode === "interval" ? o.mining.blockTime : undefined, e),
  "--no-mining": (o, e) => when(o.mining?.mode === "manual", e),
  "--mixed-mining": (o, e) => when(o.mining?.mode === "interval" && o.mining.mixed === true, e),
  "--transaction-coalescing-window": (o, e) => value(coalescing(o.mining)?.window, e),
  "--order": (o, e) => value(o.mining?.order, e),
  "--max-transactions": (o, e) => value(o.mining?.maxTransactions, e),
  "--fork-url": (o, e) => forkUrls(o.fork).flatMap((url) => [e.flag, url]),
  "--fork-block-number": (o, e) => value(o.fork?.blockNumber, e),
  "--fork-transaction-hash": (o, e) => value(o.fork?.transactionHash, e),
  "--fork-chain-id": (o, e) => value(o.fork?.chainId, e),
  "--fork-header": (o, e) =>
    Object.entries(o.fork?.headers ?? {}).flatMap(([name, header]) => [
      e.flag,
      Redacted.make(`${name}: ${Redacted.isRedacted(header) ? Redacted.value(header) : header}`)
    ]),
  "--timeout": (o, e) => value(o.fork?.timeout, e),
  "--retries": (o, e) => value(o.fork?.retries, e),
  "--fork-retry-backoff": (o, e) => value(o.fork?.retryBackoff, e),
  "--compute-units-per-second": (o, e) =>
    value(Predicate.isNumber(o.fork?.rateLimit) ? o.fork.rateLimit : undefined, e),
  "--no-rate-limit": (o, e) => when(o.fork?.rateLimit === "disabled", e),
  "--no-storage-caching": (o, e) => when(o.fork?.noStorageCaching, e),
  "--fork-state-by-number": (o, e) => when(o.fork?.stateByNumber, e),
  "--no-fork-node-info": (o, e) => when(o.fork?.noNodeInfo, e),
  "--no-bal": (o, e) => when(o.fork?.noBal, e),
  "--state": (o, e) => value(o.state?.path, e),
  "--load-state": (o, e) => value(o.state?.load, e),
  "--dump-state": (o, e) => value(o.state?.dump, e),
  "--state-interval": (o, e) => value(o.state?.interval, e),
  "--preserve-historical-states": (o, e) => when(o.state?.preserveHistorical, e),
  "--prune-history": (o, e) => optional(o.state?.pruneHistory, e),
  "--max-persisted-states": (o, e) => value(o.state?.maxPersistedStates, e),
  "--transaction-block-keeper": (o, e) => value(o.state?.transactionBlockKeeper, e),
  "--gas-limit": (o, e) => value(Predicate.isBigInt(o.evm?.gasLimit) ? o.evm.gasLimit : undefined, e),
  "--disable-block-gas-limit": (o, e) => when(o.evm?.gasLimit === "disabled", e),
  "--enable-tx-gas-limit": (o, e) => when(o.evm?.txGasLimit, e),
  "--gas-price": (o, e) => value(o.evm?.gasPrice, e),
  "--block-base-fee-per-gas": (o, e) => value(o.evm?.baseFee, e),
  "--disable-min-priority-fee": (o, e) => when(o.evm?.disableMinPriorityFee, e),
  "--code-size-limit": (o, e) => value(Predicate.isNumber(o.evm?.codeSizeLimit) ? o.evm.codeSizeLimit : undefined, e),
  "--disable-code-size-limit": (o, e) => when(o.evm?.codeSizeLimit === "disabled", e),
  "--memory-limit": (o, e) => value(o.evm?.memoryLimit, e),
  "--steps-tracing": (o, e) => when(o.evm?.stepsTracing, e),
  "--disable-default-create2-deployer": (o, e) => when(o.evm?.disableCreate2Deployer, e),
  "--disable-pool-balance-checks": (o, e) => when(o.evm?.disablePoolBalanceChecks, e),
  // Ethereum is anvil's default network, so it gets no flag.
  "--network": (o, e) =>
    value(o.network === undefined || o.network === "ethereum" || o.network === "celo" ? undefined : o.network, e),
  "--celo": (o, e) => when(o.network === "celo", e),
  "--tempo.fee-payer": (o, e) => value(feePayerAddress(o.tempo?.feePayer, o.accounts), e),
  "--tempo.epoch-length": (o, e) => value(o.tempo?.epochLength, e),
  "--tempo.consensus-seed": (o, e) => value(o.tempo?.consensusSeed, e),
  "--base-activation-admin": (o, e) => value(o.base?.activationAdmin, e),
  "--verbosity": (o) =>
    o.logging?.verbosity === undefined || o.logging.verbosity === 0 ? [] : [`-${"v".repeat(o.logging.verbosity)}`],
  "--quiet": (o, e) => when(o.logging?.quiet, e),
  "--json": (o, e) => when(o.logging?.format === "json", e),
  "--md": (o, e) => when(o.logging?.format === "markdown", e),
  "--color": (o, e) => value(o.logging?.color, e),
  "--print-traces": (o, e) => when(o.logging?.printTraces, e),
  "--disable-console-log": (o, e) => when(o.logging?.disableConsoleLog, e)
}

const canonicalNames: ReadonlyMap<string, FlagSpec> = new Map(
  anvilFlags.flags.flatMap((entry) =>
    [entry.flag, entry.short, ...entry.aliases, ...entry.hiddenAliases]
      .filter(Predicate.isNotUndefined)
      .map((name) => [name, entry] as const)
  )
)

/** The flag a command-line token names: `--flag=v`, `--flag`, `-p0`, `-vvv`; values and negative numbers are none. */
const flagName = (token: string): string | undefined => {
  if (!token.startsWith("-") || /^-\d/.test(token)) return undefined
  if (token.startsWith("--")) return token.split("=")[0]
  return token.slice(0, 2)
}

const checkExtraArgs = (
  extraArgs: ReadonlyArray<string>,
  emitted: ReadonlySet<string>,
  capabilities: Anvil.Capabilities
): Result.Result<void, DevnetError.DevnetError> => {
  for (const token of extraArgs) {
    const name = flagName(token)
    if (name === undefined) continue
    const entry = canonicalNames.get(name)
    if (entry === undefined) {
      if (capabilities.flags.has(name)) continue
      return failure(new DevnetError.Unsupported({ capability: name, engine: `anvil ${capabilities.version}` }))
    }
    if (emitted.has(entry.flag)) {
      return invalid(
        "anvil.extraArgs",
        `"${token}" sets ${entry.flag}, which devnet already emits from anvil.${entry.field}; set that option instead`
      )
    }
  }
  return Result.succeed(undefined)
}

/** The arguments, environment and preparation of one anvil start. */
export interface Built {
  readonly args: ReadonlyArray<Token>
  readonly env: Readonly<Record<string, string | Redacted.Redacted<string>>>
  readonly redaction: Redaction.Redaction
  readonly files: ReadonlyArray<{ readonly path: string; readonly contents: string }>
  readonly decompress: ReadonlyArray<{ readonly from: string; readonly to: string }>
  readonly port: { readonly _tag: "Discover" } | { readonly _tag: "Fixed"; readonly port: number }
  readonly hardfork: Hardfork.Resolved
  readonly fields: ReadonlySet<FieldPath>
}

/** Builds anvil's command line for a chain; pure and deterministic (flag table order). */
export const build = (
  config: Anvil.Config,
  capabilities: Anvil.Capabilities
): Result.Result<Built, DevnetError.DevnetError> => {
  const { family } = config
  const user = config.options

  const network = family.network
  if (network === "celo" ? !capabilities.celo : !capabilities.networks.has(network)) {
    return failure(
      new DevnetError.FamilyUnavailable({
        family: family.name,
        binary: capabilities.binary.path,
        version: capabilities.version
      })
    )
  }

  const conflict = conflicts(config, user)
  if (Result.isFailure(conflict)) return Result.fail(conflict.failure)
  const hardfork = Hardfork.resolve({
    namespace: family.hardforkNamespace,
    input: config.hardfork,
    table: capabilities.table
  })
  if (Result.isFailure(hardfork)) return failure(hardfork.failure.reason)
  const fromSource = sourceOptions(config.source, config.directory)
  if (Result.isFailure(fromSource)) return Result.fail(fromSource.failure)

  const defaults: AnvilOptions = {
    server: {
      port: 0,
      host: "127.0.0.1",
      threads: 1,
      noRequestSizeLimit: true,
      configOut: join(config.directory, "anvil.json")
    },
    chain: { id: config.chainId, hardfork: hardfork.success.flag, slotsInAnEpoch },
    mining: { mode: "coalesce", window: Millis(coalescingWindow) },
    logging: { color: "never" }
  }
  const familyOptions: AnvilOptions = {
    network,
    ...(family.defaults.baseFee === undefined ? {} : { evm: { baseFee: Wei(family.defaults.baseFee) } })
  }
  const merged = merge([defaults, familyOptions, fromSource.success.options, {
    ...user,
    chain: { ...user.chain, hardfork: undefined }
  }])
  // anvil rejects --color with --json, so devnet's colour default gives way to JSON logs.
  const logging = merged.logging?.format === "json" && user.logging?.color === undefined
    ? { ...merged.logging, color: undefined }
    : merged.logging
  const options: AnvilOptions = { ...merged, logging, chain: { ...merged.chain, hardfork: hardfork.success.flag } }

  const validated = AnvilOptionsModule.validate(options)
  if (Result.isFailure(validated)) return Result.fail(validated.failure)

  const args: Array<Token> = []
  const emitted = new Set<string>()
  const fields = new Set<FieldPath>()
  for (const entry of anvilFlags.flags) {
    const render = renderers[entry.flag]
    if (render === undefined) continue
    const tokens = render(options, entry)
    if (tokens.length === 0) continue
    if (!capabilities.flags.has(entry.flag)) {
      return failure(new DevnetError.Unsupported({ capability: entry.flag, engine: `anvil ${capabilities.version}` }))
    }
    args.push(...tokens)
    emitted.add(entry.flag)
    fields.add(entry.field)
  }

  const extraArgs = options.extraArgs ?? []
  const extra = checkExtraArgs(extraArgs, emitted, capabilities)
  if (Result.isFailure(extra)) return Result.fail(extra.failure)

  const redaction = [
    ...forkUrls(options.fork).map((url) => Redaction.fromUrl(url)),
    Redaction.fromHeaders(options.fork?.headers ?? {})
  ].reduce(Redaction.combine, Redaction.empty)

  const port = options.server?.port ?? 0
  return Result.succeed({
    args: [...args, ...extraArgs],
    env: options.env ?? {},
    redaction,
    files: fromSource.success.files,
    decompress: fromSource.success.decompress,
    port: port === 0 ? { _tag: "Discover" } : { _tag: "Fixed", port },
    hardfork: hardfork.success,
    fields
  })
}
