/**
 * The `devnet` command line: `up`, `state build`, `capture`, `bundler`, `doctor` and `sweep`.
 *
 * @since 0.0.1
 */
import * as Argument from "effect/cli/Argument"
import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

import type * as DevBundler from "../../effect/DevBundler.ts"
import { bundler } from "./bundler.ts"
import { capture } from "./capture.ts"
import { doctor } from "./doctor.ts"
import { invalidConfig } from "./errors.ts"
import { stateBuild } from "./stateBuild.ts"
import { sweep } from "./sweep.ts"
import { up } from "./up.ts"

const config = Argument.String("config").pipe(
  Argument.withDescription("The config module (default: ./devnet.config.ts, then .js and .mjs)"),
  Argument.optional
)
const exportName = Flag.String("export").pipe(
  Flag.withDescription("The config module's export holding the declaration"),
  Flag.withDefault("default")
)
const jsonFlag = Flag.Boolean("json").pipe(Flag.withDescription("Print JSON instead of text"), Flag.withDefault(false))
const optionalString = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.optional)

const upCommand = Command.make("up", {
  config,
  exportName,
  manifest: Flag.String("manifest").pipe(
    Flag.withDescription("Where to write the manifest apps and tests attach with"),
    Flag.withDefault(".devnet/manifest.json")
  ),
  // Not `--env-file`: Node takes that flag for itself wherever it appears.
  envFile: Flag.String("env-path").pipe(
    Flag.withDescription("Where to write the .env file"),
    Flag.withDefault(".devnet/.env")
  ),
  envPrefix: Flag.String("env-prefix").pipe(
    Flag.withDescription("The prefix of every .env key, such as VITE_DEVNET_ for a Vite app"),
    Flag.withDefault("DEVNET_")
  ),
  relayer: Flag.Literals("relayer", ["manual", "auto"]).pipe(
    Flag.withDescription("The relayer's mode, when the declaration has one (default auto)"),
    Flag.optional
  ),
  json: jsonFlag
}, (input) =>
  up({
    config: Option.getOrUndefined(input.config),
    exportName: input.exportName,
    manifest: input.manifest,
    envFile: input.envFile,
    envPrefix: input.envPrefix,
    relayer: Option.getOrUndefined(input.relayer),
    json: input.json
  })).pipe(
    Command.withDescription(
      "Start a devnet, write its manifest and .env once it is ready, and run until Ctrl-C (which removes both)"
    )
  )

const buildCommand = Command.make("build", {
  config,
  exportNames: Flag.String("export").pipe(
    Flag.withDescription("The config module's exports holding the declarations, comma-separated, built in order"),
    Flag.withDefault("default")
  ),
  out: optionalString("out", "The cache directory (default: $DEVNET_CACHE_DIR/modules, else .devnet/cache)"),
  check: Flag.Boolean("check").pipe(
    Flag.withDescription("Build nothing; fail when a layer is missing or stale"),
    Flag.withDefault(false)
  ),
  force: Flag.Boolean("force").pipe(
    Flag.withDescription(
      "Delete the cache directory once, before the first export builds, so every layer is built again"
    ),
    Flag.withDefault(false)
  ),
  determinism: Flag.Boolean("determinism").pipe(
    Flag.withDescription("Build every layer twice into fresh directories; fail when their files differ"),
    Flag.withDefault(false)
  ),
  json: jsonFlag
}, (input) =>
  stateBuild({
    config: Option.getOrUndefined(input.config),
    exportNames: input.exportNames.split(",").map((name) => name.trim()).filter((name) => name.length > 0),
    out: Option.getOrUndefined(input.out),
    check: input.check,
    force: input.force,
    determinism: input.determinism,
    json: input.json
  })).pipe(Command.withDescription("Build the cached state of every setup module of one or more declarations"))

const stateCommand = Command.make("state").pipe(
  Command.withDescription("Cached chain state"),
  Command.withSubcommands([buildCommand])
)

const captureCommand = Command.make("capture", {
  config,
  exportName,
  out: optionalString("out", "The cache directory (default: $DEVNET_CACHE_DIR/modules, else .devnet/cache)"),
  envFile: optionalString("load-env", "An env file to load before the config, for fork RPC URLs"),
  verifyOnly: Flag.Boolean("verify-only").pipe(
    Flag.withDescription("Check the cached captures without any RPC; fail when one is missing or stale"),
    Flag.withDefault(false)
  ),
  refresh: Flag.Boolean("refresh").pipe(
    Flag.withDescription("Capture again even when a valid capture is cached"),
    Flag.withDefault(false)
  ),
  json: jsonFlag
}, (input) =>
  capture({
    config: Option.getOrUndefined(input.config),
    exportName: input.exportName,
    out: Option.getOrUndefined(input.out),
    envFile: Option.getOrUndefined(input.envFile),
    verifyOnly: input.verifyOnly,
    refresh: input.refresh,
    json: input.json
  })).pipe(Command.withDescription("Capture real contract state from fork RPCs into the cache"))

const entryPointVersions = new Set(["0.6", "0.7", "0.8", "0.9"])

const parseEntryPoints = (text: string) =>
  Effect.suspend(() => {
    const versions = text.split(",").map((part) => part.trim()).filter((part) => part.length > 0)
    const unknown = versions.filter((version) => !entryPointVersions.has(version))
    return unknown.length === 0
      ? Effect.succeed(versions as ReadonlyArray<DevBundler.EntryPointVersion>)
      : Effect.fail(invalidConfig("bundler", "--entry-points", `has unknown versions: ${unknown.join(", ")}`))
  })

const bundlerCommand = Command.make("bundler", {
  backend: Flag.Literals("backend", ["dev", "alto", "rundler"]).pipe(
    Flag.withDescription("dev runs against --rpc; alto and rundler against a chain of a running `devnet up`"),
    Flag.withDefault("dev")
  ),
  rpc: optionalString("rpc", "The anvil to bundle for (dev backend)"),
  config: optionalString("config", "The config module of the running devnet (alto and rundler backends)"),
  exportName,
  manifest: Flag.String("manifest").pipe(
    Flag.withDescription("The running devnet's manifest (alto and rundler backends)"),
    Flag.withDefault(".devnet/manifest.json")
  ),
  chain: optionalString("chain", "The devnet chain to bundle for (default: the first)"),
  entryPoints: optionalString("entry-points", "EntryPoint versions, such as 0.7,0.8 (default: every deployed one)"),
  host: Flag.String("host").pipe(Flag.withDescription("The dev bundler's host"), Flag.withDefault("127.0.0.1")),
  port: Flag.Int("port").pipe(Flag.withDescription("The dev bundler's port (0: a free one)"), Flag.withDefault(0)),
  mode: Flag.Literals("mode", ["immediate", "auto", "manual"]).pipe(
    Flag.withDescription("When the dev bundler bundles"),
    Flag.withDefault("immediate")
  ),
  validation: Flag.Literals("validation", ["entrypoint", "full", "off"]).pipe(
    Flag.withDescription("How much the dev bundler validates (full: ERC-7562)"),
    Flag.withDefault("entrypoint")
  ),
  json: jsonFlag
}, (input) =>
  Effect.gen(function*() {
    const entryPoints = Option.isSome(input.entryPoints) ? yield* parseEntryPoints(input.entryPoints.value) : undefined
    return yield* bundler({
      backend: input.backend,
      rpc: Option.getOrUndefined(input.rpc),
      config: Option.getOrUndefined(input.config),
      exportName: input.exportName,
      manifest: input.manifest,
      chain: Option.getOrUndefined(input.chain),
      entryPoints,
      host: input.host,
      port: input.port,
      bundling: input.mode,
      validation: input.validation,
      json: input.json
    })
  })).pipe(Command.withDescription("Run an ERC-4337 bundler until Ctrl-C"))

const doctorCommand = Command.make("doctor", {
  config: optionalString("config", "A config module: its needs decide which optional checks must pass"),
  exportName,
  json: jsonFlag
}, (input) => doctor({ config: Option.getOrUndefined(input.config), exportName: input.exportName, json: input.json }))
  .pipe(Command.withDescription("Check this machine for what devnet needs"))

const sweepCommand = Command.make("sweep", {
  dryRun: Flag.Boolean("dry-run").pipe(
    Flag.withDescription("List what would be removed, remove nothing"),
    Flag.withDefault(false)
  ),
  olderThan: optionalString("older-than", "Also remove Docker resources older than this, such as \"2 hours\""),
  docker: Flag.Boolean("docker").pipe(
    Flag.withDescription("Sweep Docker too (--no-docker skips it)"),
    Flag.withDefault(true)
  ),
  json: jsonFlag
}, (input) =>
  Effect.gen(function*() {
    let olderThan: Duration.Duration | undefined
    if (Option.isSome(input.olderThan)) {
      const decoded = Duration.fromInput(input.olderThan.value as Duration.Input)
      if (Option.isNone(decoded)) {
        return yield* invalidConfig("sweep", "--older-than", `"${input.olderThan.value}" is not a duration`)
      }
      olderThan = decoded.value
    }
    return yield* sweep({ dryRun: input.dryRun, olderThan, docker: input.docker, json: input.json })
  })).pipe(Command.withDescription("Stop processes and remove containers that dead devnet runs left behind"))

/**
 * The root `devnet` command.
 *
 * @internal
 */
export const cli = Command.make("devnet").pipe(
  Command.withDescription("Local blockchain environments for viem: start, cache, bundle, check and clean up"),
  Command.withSubcommands([upCommand, stateCommand, captureCommand, bundlerCommand, doctorCommand, sweepCommand])
)
