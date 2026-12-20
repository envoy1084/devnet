/**
 * Starting anvil from a chain's description.
 *
 * `Anvil.Config` describes one chain: its family, hardfork, chain id, source and `AnvilOptions`. `toArgs` turns it
 * into exactly one command line, deterministic and in a fixed flag order, with devnet's defaults for flake-free
 * tests: a port anvil picks itself, one thread, an explicit hardfork, a pinned genesis time, transactions grouped
 * into one block, a zero base fee and no colour. Values the user sets win over the source's, which win over the
 * family's, which win over devnet's; a contradiction is an error naming both.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Context from "effect/Context"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import type * as HttpClient from "effect/http/HttpClient"
import * as Inspectable from "effect/Inspectable"
import * as Path from "effect/Path"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import * as Schedule from "effect/Schedule"
import type * as Scope from "effect/Scope"
import * as zlib from "node:zlib"
import type { Address, Hex } from "viem"

import type { AnvilOptions } from "./AnvilOptions.ts"
import * as Backend from "./Backend.ts"
import * as Binary from "./Binary.ts"
import * as DevnetError from "./DevnetError.ts"
import type * as Family from "./Family.ts"
import type * as Hardfork from "./Hardfork.ts"
import * as AnvilArgs from "./internal/anvilArgs.ts"
import { fromHelp } from "./internal/anvilCapabilities.ts"
import * as AnvilNode from "./internal/anvilNode.ts"
import { proxiedSource } from "./internal/forkProxy.ts"
import * as Ports from "./Ports.ts"
import * as Readiness from "./Readiness.ts"
import * as Redaction from "./Redaction.ts"
import type * as Source from "./Source.ts"
import { Millis } from "./Units.ts"

const InstanceTypeId = "~devnet/effect/Anvil/Instance"

/**
 * One chain to start with anvil.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Config {
  /** The chain's name, for logs and errors. */
  readonly chain: string
  readonly family: Family.Family.Any
  /** A hardfork of the family, an alias, or `"mainnet"`. */
  readonly hardfork: string
  /** `undefined` only for forks, which keep the upstream chain's id. */
  readonly chainId: number | undefined
  readonly source: Source.Source
  readonly options: AnvilOptions
  /** Seconds between block timestamps, or `"wall-clock"` to follow real time. */
  readonly timestampInterval: number | "wall-clock"
  /** An empty directory for this instance: anvil's working directory, its accounts file, decompressed states. */
  readonly directory: string
  /** What anvil does not emulate for this chain: the family's by default, with a preset's own added. */
  readonly caveats?: ReadonlyArray<Family.Caveat> | undefined
  /** The backend that runs anvil, such as a container; the default one when none. */
  readonly backend?: Backend.Ref | undefined
}

/**
 * What one anvil binary supports, read from its `--markdown-help`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Capabilities {
  readonly binary: Binary.Resolved
  /** The version, such as `"1.10.1"`. */
  readonly version: string
  /** Whether this is the version devnet's flag table was written for. */
  readonly tested: boolean
  /** The flags it accepts: its visible flags, and the table's hidden ones when it is the tested version. */
  readonly flags: ReadonlySet<string>
  /** The networks `--network` accepts; release builds have all five. */
  readonly networks: ReadonlySet<"ethereum" | "optimism" | "base" | "tempo" | "monad">
  readonly celo: boolean
  readonly table: Hardfork.Table
}

/**
 * devnet's defaults for every anvil it starts, beyond those of the chain's family.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const defaults: {
  /** The genesis time of fresh chains: 2026-01-01T00:00:00Z. */
  readonly genesisTimestamp: bigint
  /** How long automine waits to group transactions into one block. */
  readonly coalescingWindow: Millis
  /**
   * `chain.slotsInAnEpoch`: 0, so `safe` and `finalized` name the latest block, which a loaded state still has
   * (anvil's own 32 puts them 32 and 64 blocks back).
   */
  readonly slotsInAnEpoch: number
  readonly threads: number
  readonly host: string
} = {
  genesisTimestamp: AnvilArgs.genesisTimestamp,
  coalescingWindow: Millis(AnvilArgs.coalescingWindow),
  slotsInAnEpoch: AnvilArgs.slotsInAnEpoch,
  threads: 1,
  host: "127.0.0.1"
}

/**
 * anvil's command line for a chain, with what must happen before the start.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Args {
  /**
   * The arguments, with fork URLs, headers and mnemonics kept `Redacted` in devnet's logs, errors and pid files. A local
   * anvil forks through a loopback proxy (`Anvil.start`), so an upstream's URL and headers never reach its command line.
   */
  readonly args: ReadonlyArray<string | Redacted.Redacted<string>>
  readonly env: Readonly<Record<string, string | Redacted.Redacted<string>>>
  /** The secrets to keep out of anvil's logs. */
  readonly redaction: Redaction.Redaction
  /** Files to write before the start, such as a genesis given as an object. */
  readonly files: ReadonlyArray<{ readonly path: string; readonly contents: string }>
  /** `.json.gz` states to decompress before the start; anvil reads plain JSON only. */
  readonly decompress: ReadonlyArray<{ readonly from: string; readonly to: string }>
  readonly port: { readonly _tag: "Discover" } | { readonly _tag: "Fixed"; readonly port: number }
  readonly hardfork: Hardfork.Resolved
}

/**
 * Builds anvil's command line for a chain.
 *
 * **Details**
 *
 * The flags come out in the order of devnet's flag table, so equal configs give equal command lines. Every flag is
 * checked against the binary's capabilities, so a flag a build lacks (such as `--network base` in a source build)
 * fails with `Unsupported` or `FamilyUnavailable` instead of an anvil error. `extraArgs` are appended; one that
 * sets a flag devnet already emits, in any spelling, fails with `InvalidConfig`.
 *
 * **Gotchas**
 *
 * anvil has no environment form for fork URLs and headers, so they are on its command line, which other users of
 * the machine can read with `ps`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const toArgs = (config: Config, capabilities: Capabilities): Result.Result<Args, DevnetError.DevnetError> =>
  Result.map(
    // A configuration error names the chain whose options it is about.
    Result.mapError(AnvilArgs.build(config, capabilities), (error) =>
      error.chain === undefined
        ? new DevnetError.DevnetError({
          module: error.module,
          method: error.method,
          chain: config.chain,
          reason: error.reason
        })
        : error),
    (built) => ({
      args: built.args,
      env: built.env,
      redaction: built.redaction,
      files: built.files,
      decompress: built.decompress,
      port: built.port,
      hardfork: built.hardfork
    })
  )

/**
 * What `anvil_nodeInfo` reports about a running node.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface NodeInfo {
  /** As anvil prints it, such as `"Bpo2"` or `"Karst"`. */
  readonly hardFork: string
  readonly network: string
  readonly chainId: number
  readonly baseFee: bigint
  readonly gasLimit: bigint
  readonly forkUrlHost: string | undefined
  readonly forkBlockNumber: bigint | undefined
}

/**
 * A running anvil, valid until the scope that started it closes.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Instance extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [InstanceTypeId]: typeof InstanceTypeId
  readonly chain: string
  readonly family: Family.Family.Any
  readonly hardfork: Hardfork.Resolved
  readonly chainId: number
  readonly rpcUrl: string
  readonly wsUrl: string
  readonly port: number
  /** The dev accounts and their keys, from anvil's accounts file. */
  readonly accounts: ReadonlyArray<{ readonly address: Address; readonly privateKey: Redacted.Redacted<Hex> }>
  readonly nodeInfo: NodeInfo
  readonly capabilities: Capabilities
  readonly node: Backend.NodeHandle
  /** The command line with secrets redacted, for manifests and errors. */
  readonly argv: ReadonlyArray<string>
  readonly caveats: ReadonlyArray<Family.Caveat>
}

/**
 * Checks whether a value is an `Instance`.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isInstance = (u: unknown): u is Instance => Predicate.hasProperty(u, InstanceTypeId)

const InstanceProto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [InstanceTypeId]: InstanceTypeId,
  toJSON(this: Instance) {
    return {
      _id: "Anvil.Instance",
      chain: this.chain,
      family: this.family.name,
      hardfork: this.hardfork.flag,
      chainId: this.chainId,
      rpcUrl: this.rpcUrl,
      argv: this.argv
    }
  }
}

/**
 * How long `start` waits for a fresh anvil to become ready.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const StartupTimeout: Context.Reference<Duration.Input> = Context.Reference<Duration.Input>(
  "devnet/Anvil/StartupTimeout",
  { defaultValue: () => "15 seconds" }
)

/**
 * How long `start` waits for a forking anvil, which first reads the upstream chain, to become ready.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const ForkStartupTimeout: Context.Reference<Duration.Input> = Context.Reference<Duration.Input>(
  "devnet/Anvil/ForkStartupTimeout",
  { defaultValue: () => "90 seconds" }
)

const warnedUntested = new Set<string>()

/**
 * Reads what a binary supports from its `--markdown-help`, once per binary identity.
 *
 * **Details**
 *
 * A version other than the one devnet's flag table was written for logs a warning once; its hidden flags are then
 * treated as absent.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const probe: (binary: Binary.Resolved) => Effect.Effect<Capabilities, DevnetError.DevnetError, Binary.Binary> =
  Effect.fnUntraced(function*(binary) {
    const help = yield* Binary.capture(binary, ["--markdown-help"])
    const capabilities = yield* Result.match(fromHelp(binary, help), {
      onFailure: Effect.fail,
      onSuccess: Effect.succeed
    })
    if (!capabilities.tested && !warnedUntested.has(binary.identity)) {
      warnedUntested.add(binary.identity)
      yield* Effect.logWarning(`devnet: anvil ${capabilities.version} is not the tested 1.10.1; hidden flags are off`)
    }
    return capabilities
  })

// With port 0 anvil binds every `--host` address to a port of its own and reports only the first, so a chain that
// listens on several addresses gets one free port shared by all of them.
const withSharedPort = Effect.fnUntraced(function*(server: AnvilOptions["server"]) {
  const hosts = typeof server?.host === "string" ? [server.host] : server?.host ?? []
  if (hosts.length < 2 || (server?.port ?? 0) !== 0) return server
  const port = yield* Effect.gen(function*() {
    const ports = yield* Ports.Ports
    const port = yield* ports.allocate({ host: hosts[0] })
    yield* Effect.forEach(hosts.slice(1), (host) => ports.check(port, { host }), { discard: true })
    return port
  }).pipe(Effect.retry({ times: 4 }), Effect.provide(Ports.layer))
  return { ...server, port }
})

const prepare = Effect.fnUntraced(function*(config: Config, args: Args) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  yield* fs.makeDirectory(config.directory, { recursive: true })
  for (const file of args.files) {
    yield* fs.makeDirectory(path.dirname(file.path), { recursive: true })
    yield* fs.writeFileString(file.path, file.contents)
  }
  for (const { from, to } of args.decompress) {
    const compressed = yield* fs.readFile(from)
    yield* fs.writeFile(to, zlib.gunzipSync(compressed))
  }
})

/**
 * Prepares a chain's instance directory (genesis files, decompressed states) and returns the backend spec that
 * starts its anvil.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const toSpec: (
  config: Config,
  capabilities: Capabilities
) => Effect.Effect<
  { readonly spec: Backend.Spec; readonly args: Args },
  DevnetError.DevnetError,
  FileSystem.FileSystem | Path.Path
> = Effect.fnUntraced(function*(config, capabilities) {
  const args = yield* Result.match(toArgs(config, capabilities), { onFailure: Effect.fail, onSuccess: Effect.succeed })
  yield* Effect.mapError(prepare(config, args), (cause) =>
    new DevnetError.DevnetError({
      module: "Anvil",
      method: "start",
      chain: config.chain,
      reason: new DevnetError.InvalidConfig({ path: "source", description: cause.message })
    }))

  const chainId = config.chainId === undefined ? undefined : `0x${config.chainId.toString(16)}`
  const spec: Backend.Spec = {
    engine: "anvil",
    name: "anvil",
    chain: config.chain,
    binary: capabilities.binary,
    args: args.args,
    env: args.env,
    // With a Foundry profile, fork URL aliases come from the project's foundry.toml.
    cwd: config.options.server?.profile === undefined ? config.directory : globalThis.process.cwd(),
    port: args.port,
    // A fixed port needs no listening line, which `--quiet` hides; a discovered port is read from it.
    readiness: args.port._tag === "Fixed"
      ? Readiness.rpc({ expect: (result) => chainId === undefined || result === chainId })
      : Readiness.all(
        Readiness.logLine(/^Listening on /),
        Readiness.rpc({ expect: (result) => chainId === undefined || result === chainId })
      ),
    redaction: args.redaction,
    cost: 1,
    backend: config.backend
  }
  return { spec, args }
})

// anvil's own messages for a fork upstream it cannot reach, and for a taken port.
const forkUnreachable =
  /failed to fetch network chain ID|error sending request|connection refused|Connection refused|could not connect/i
const portTaken = /address already in use/i

const classify = (config: Config, error: DevnetError.DevnetError): DevnetError.DevnetError => {
  if (error.reason._tag !== "ProcessCrashed") return error
  const output = error.reason.outputTail.join("\n")
  const wrap = (reason: DevnetError.Reason) =>
    new DevnetError.DevnetError({ module: "Anvil", method: "start", chain: config.chain, reason })
  if (config.source._tag === "Fork" && forkUnreachable.test(output)) {
    const host = URL.parse(Redaction.url(config.source.urls[0]!))?.host ?? "<redacted url>"
    return wrap(new DevnetError.ForkUnavailable({ host, cause: error }))
  }
  if (portTaken.test(output)) {
    return wrap(
      new DevnetError.PortUnavailable({ host: "127.0.0.1", port: config.options.server?.port ?? 0, cause: error })
    )
  }
  return error
}

const loggedCaveats = new Set<string>()

/**
 * Starts anvil for a chain and waits until it runs what was asked for.
 *
 * **Details**
 *
 * - Resolves and probes the binary, prepares the instance directory and starts anvil through the `Backend`.
 * - Waits up to `StartupTimeout` (`ForkStartupTimeout` for forks) for the listening line and `eth_chainId`.
 * - Sets the block timestamp interval, checks `anvil_nodeInfo` against the hardfork, network and chain id, and
 *   reads the dev accounts.
 * - A fork upstream that cannot be reached fails with `ForkUnavailable` naming only its host.
 *
 * **Example** (A fresh OP Stack chain)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Anvil, Family, Source } from "devnet/effect"
 *
 * const program = Effect.gen(function*() {
 *   const anvil = yield* Anvil.start({
 *     chain: "op",
 *     family: Family.opStack,
 *     hardfork: "mainnet",
 *     chainId: 901,
 *     source: Source.empty(),
 *     options: {},
 *     timestampInterval: 2,
 *     directory: "/tmp/devnet/op"
 *   })
 *   return anvil.rpcUrl
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const start: (config: Config, options?: { readonly binary?: string | undefined }) => Effect.Effect<
  Instance,
  DevnetError.DevnetError,
  Backend.Backend | Binary.Binary | FileSystem.FileSystem | Path.Path | HttpClient.HttpClient | Scope.Scope
> = Effect.fn("Anvil.start")(function*(config, options) {
  const binary = yield* Binary.resolve(Binary.anvil, { explicit: options?.binary })
  const capabilities = yield* probe(binary)
  const backend = yield* Backend.Backend
  // A local anvil forks through a loopback proxy that holds the upstream URL and headers, so they stay off its
  // command line; a container's anvil cannot reach this host's loopback.
  const source = backend.kind === "process" ? yield* proxiedSource(config.source) : config.source
  const server = backend.kind === "process" ? yield* withSharedPort(config.options.server) : config.options.server
  const { args, spec } = yield* toSpec({ ...config, source, options: { ...config.options, server } }, capabilities)
  const timeout = config.source._tag === "Fork" ? yield* ForkStartupTimeout : yield* StartupTimeout

  const node = yield* backend.start(spec).pipe(
    Effect.provideService(Readiness.Timeout, timeout),
    Effect.mapError((error) => classify(config, error))
  )

  if (config.timestampInterval !== "wall-clock") {
    yield* AnvilNode.call(config.chain, node.rpcUrl, "anvil_setBlockTimestampInterval", [config.timestampInterval])
  }
  const info = yield* AnvilNode.nodeInfo(config.chain, node.rpcUrl)
  yield* Result.match(
    AnvilNode.verifyNodeInfo(config.chain, {
      hardfork: args.hardfork,
      network: config.family.network,
      chainId: config.chainId
    }, info),
    { onFailure: Effect.fail, onSuccess: Effect.succeed }
  )
  const fs = yield* FileSystem.FileSystem
  const configOut = config.options.server?.configOut ?? `${config.directory.replace(/\/+$/, "")}/anvil.json`
  // anvil writes the config file after it starts answering RPC, so the first read can come before the file exists
  // or while it is half written: read it again for up to two seconds.
  const accounts = yield* Effect.mapError(fs.readFileString(configOut), (cause) =>
    new DevnetError.DevnetError({
      module: "Anvil",
      method: "start",
      chain: config.chain,
      reason: new DevnetError.ReadinessFailed({ process: "anvil", check: "config-out", description: cause.message })
    })).pipe(
      Effect.flatMap((contents) =>
        Result.match(AnvilNode.accounts(config.chain, contents), { onFailure: Effect.fail, onSuccess: Effect.succeed })
      ),
      Effect.retry({ schedule: Schedule.spaced("20 millis"), times: 100 })
    )

  // A family's caveats are known to everyone using it: logged once per process. A preset's own warn once per chain.
  const caveats = config.caveats ?? config.family.caveats
  for (const caveat of caveats) {
    const ofFamily = config.family.caveats.includes(caveat)
    const key = ofFamily ? caveat.id : `${config.chain}/${caveat.id}`
    if (loggedCaveats.has(key)) continue
    loggedCaveats.add(key)
    yield* ofFamily
      ? Effect.logInfo(`devnet: ${config.family.name} caveat ${caveat.id}: ${caveat.description}`)
      : Effect.logWarning(`devnet: chain "${config.chain}" caveat ${caveat.id}: ${caveat.description}`)
  }

  const instance = Object.create(InstanceProto)
  instance.chain = config.chain
  instance.family = config.family
  instance.hardfork = args.hardfork
  instance.chainId = info.chainId
  instance.rpcUrl = node.rpcUrl
  instance.wsUrl = node.wsUrl
  instance.port = node.port
  instance.accounts = accounts
  instance.nodeInfo = info
  instance.capabilities = capabilities
  instance.node = node
  instance.argv = node.argv
  instance.caveats = caveats
  return instance as Instance
})
