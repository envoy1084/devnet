/**
 * Finding and checking the binaries a devnet runs.
 *
 * anvil comes from Foundry (`foundryup --install v1.10.1`), Rundler from its releases. `resolve` looks for a binary
 * in a fixed order (an explicit path, an environment variable, Foundry's install directory, `PATH`), runs it once
 * to read its version, and rejects versions outside the supported range with the command that installs a good one.
 * Results are cached by the binary's identity on disk, so replacing a binary is noticed, and failures are never
 * cached.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Arr from "effect/Array"
import * as Cache from "effect/Cache"
import * as Clock from "effect/Clock"
import * as Config from "effect/Config"
import * as Context from "effect/Context"
import * as Digest from "effect/crypto/Digest"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Hash from "effect/Hash"
import * as HttpClient from "effect/http/HttpClient"
import * as Inspectable from "effect/Inspectable"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Result from "effect/Result"
import * as SemVer from "effect/SemVer"
import * as SemVerRange from "effect/SemVerRange"

import * as DevnetError from "./DevnetError.ts"
import * as BinaryAssets from "./internal/binaryAssets.ts"
import * as BinaryDownload from "./internal/binaryDownload.ts"
import { fromPlatformError } from "./internal/platformError.ts"

const ResolvedTypeId = "~devnet/effect/Binary/Resolved"

/**
 * Where a binary was found: an explicit path, its environment variable, Foundry's install directory, `PATH`, a
 * download, or a container image.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Source = "explicit" | "env" | "foundry" | "path" | "download" | "image"

/**
 * A pinned release to download when no binary is installed, by platform (`darwin-arm64`, `linux-x64`, …).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Download {
  readonly version: string
  readonly assets: Readonly<
    Record<string, {
      readonly url: string
      readonly sha256: string
      /** The path of the binary inside the archive. */
      readonly entry: string
    }>
  >
}

/**
 * How to find, check and install one binary.
 *
 * @see {@link anvil} and {@link rundler} for the binaries devnet runs
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Spec {
  readonly name: string
  /** The environment variable that points at the binary, such as `DEVNET_ANVIL_BINARY`. */
  readonly env: string
  /** Whether to search Foundry's install directory (`$FOUNDRY_DIR/bin`, then `~/.foundry/bin`). */
  readonly foundry: boolean
  readonly versionArgs: ReadonlyArray<string>
  readonly parseVersion: (output: string) => Option.Option<{
    readonly version: SemVer.SemVer
    readonly text: string
    readonly commit: string | undefined
  }>
  readonly range: SemVerRange.SemVerRange
  /** The newest version devnet is tested with; newer versions work with a warning. */
  readonly tested: string
  /** How to install a supported version, appended to errors. */
  readonly hint: string
  readonly download: Download | undefined
}

/**
 * A binary that was found and whose version is supported.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Resolved extends Equal.Equal, Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [ResolvedTypeId]: typeof ResolvedTypeId
  readonly name: string
  /** The absolute path, with symbolic links resolved. */
  readonly path: string
  readonly version: SemVer.SemVer
  /** The first line the binary printed for its version, for manifests and errors. */
  readonly versionText: string
  /** The commit the binary was built from, when it says. */
  readonly commit: string | undefined
  readonly source: Source
  /** `path:mtime:size`: two values are equal when they name the same file in the same state. */
  readonly identity: string
}

/**
 * The program of a container image, as a resolved binary: its path is the image reference and its version the
 * tag's (`0.0.0` when the tag is not a version).
 *
 * @internal
 */
export const fromImage = (name: string, image: string): Resolved => {
  const tag = image.split("@")[0]!.split(":").at(-1) ?? ""
  const resolved = Object.create(ResolvedProto)
  resolved.name = name
  resolved.path = image
  resolved.version = Result.getOrElse(
    SemVer.parse(tag.replace(/^v/, "").replace(/-.*$/, "")),
    () => SemVer.make({ major: 0, minor: 0, patch: 0 })
  )
  resolved.versionText = `${name} ${image.split("@")[0]}`
  resolved.commit = undefined
  resolved.source = "image"
  resolved.identity = image
  return resolved as Resolved
}

/**
 * Checks whether a value is a `Resolved` binary.
 *
 * @stability unstable
 * @category guards
 * @since 0.0.1
 */
export const isResolved = (u: unknown): u is Resolved => Predicate.hasProperty(u, ResolvedTypeId)

const ResolvedProto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [ResolvedTypeId]: ResolvedTypeId,
  toJSON(this: Resolved) {
    return {
      _id: "Binary.Resolved",
      name: this.name,
      path: this.path,
      version: SemVer.format(this.version),
      commit: this.commit,
      source: this.source
    }
  },
  [Hash.symbol](this: Resolved): number {
    return Hash.string(this.identity)
  },
  [Equal.symbol](this: Resolved, that: unknown): boolean {
    return isResolved(that) && this.identity === that.identity
  }
}

const versionLine = (output: string) => output.split("\n").find((line) => line.trim() !== "")?.trim() ?? ""

const parseSemVer = (input: string) => Option.getSuccess(SemVer.parse(input))

const parseRange = (input: string) => Result.getOrThrow(SemVerRange.parse(input))

/**
 * anvil, from Foundry: `DEVNET_ANVIL_BINARY`, Foundry's install directory, then `PATH`; version 1.10.1 or newer.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const anvil: Spec = {
  name: "anvil",
  env: "DEVNET_ANVIL_BINARY",
  foundry: true,
  versionArgs: ["--version"],
  parseVersion: (output) => {
    const version = /^anvil Version: (\d+\.\d+\.\d+(?:-[\w.]+)?)/m.exec(output)
    if (version === null) return Option.none()
    const commit = /^Commit SHA: ([0-9a-f]+)/m.exec(output)?.[1]
    return Option.map(parseSemVer(version[1]!), (parsed) => ({ version: parsed, text: versionLine(output), commit }))
  },
  range: parseRange(">=1.10.1"),
  tested: "1.10.1",
  hint: "install it with: foundryup --install v1.10.1",
  download: BinaryAssets.anvil
}

/**
 * Rundler, the Alchemy bundler: `DEVNET_RUNDLER_BINARY`, then `PATH`, else the pinned 0.11.0 download.
 *
 * **Gotchas**
 *
 * Rundler prints no version, so devnet checks that the binary is Rundler (from its help text) and assumes the
 * pinned 0.11.0.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const rundler: Spec = {
  name: "rundler",
  env: "DEVNET_RUNDLER_BINARY",
  foundry: false,
  versionArgs: ["--help"],
  parseVersion: (output) =>
    /^Usage: rundler\b/m.test(output)
      ? Option.map(parseSemVer(BinaryAssets.rundler.version), (version) => ({
        version,
        text: `rundler ${BinaryAssets.rundler.version} (assumed; rundler prints no version)`,
        commit: undefined
      }))
      : Option.none(),
  range: parseRange(">=0.11.0 <0.12.0"),
  tested: "0.11.0",
  hint: "set DEVNET_RUNDLER_BINARY to a rundler 0.11 binary, or set DEVNET_DOWNLOAD=1 to download it",
  download: BinaryAssets.rundler
}

/**
 * Whether `resolve` may download a missing binary. `undefined` reads `DEVNET_DOWNLOAD` (`"1"` allows it).
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const AllowDownload: Context.Reference<boolean | undefined> = Context.Reference<boolean | undefined>(
  "devnet/Binary/AllowDownload",
  { defaultValue: () => undefined }
)

/**
 * Where downloaded binaries are kept. `undefined` reads `DEVNET_CACHE_DIR`, then `$XDG_CACHE_HOME/devnet`, then
 * `~/.cache/devnet`.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const CacheDirectory: Context.Reference<string | undefined> = Context.Reference<string | undefined>(
  "devnet/Binary/CacheDirectory",
  { defaultValue: () => undefined }
)

/**
 * Service that finds binaries, checks their versions and runs them for their output.
 *
 * @see {@link layer} for the implementation
 *
 * @stability unstable
 * @category services
 * @since 0.0.1
 */
export class Binary extends Context.Service<Binary, {
  /**
   * Finds a binary and checks its version.
   *
   * Fails with `BinaryNotFound` listing every place searched, or `VersionUnsupported`, both with the spec's
   * install hint.
   */
  readonly resolve: (spec: Spec, options?: {
    readonly explicit?: string | undefined
    readonly allowDownload?: boolean | undefined
  }) => Effect.Effect<Resolved, DevnetError.DevnetError>
  /** Runs a binary once per identity and arguments and returns its standard output; failures are not cached. */
  readonly capture: (binary: Resolved, args: ReadonlyArray<string>) => Effect.Effect<string, DevnetError.DevnetError>
}>()("devnet/Binary") {}

const probeTimeout = Duration.seconds(5)

interface Candidate {
  readonly path: string
  readonly source: Source
}

const fail = (method: string, reason: DevnetError.Reason) =>
  Effect.fail(new DevnetError.DevnetError({ module: "Binary", method, reason }))

/**
 * Provides `Binary` with the file system, path and process services of the platform.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layer: Layer.Layer<
  Binary,
  never,
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | HttpClient.HttpClient
  | Digest.Digest
> = Layer.effect(
  Binary,
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    // Captured one by one: providing a captured context would also replace the caller's scope.
    const httpClient = yield* HttpClient.HttpClient
    const digest = yield* Digest.Digest
    const warned = new Set<string>()

    // Keyed by `[path, identity, ...args]` as JSON, so a binary replaced on disk is run again.
    const outputs = yield* Cache.makeWith(
      (key: string) => {
        const [file, , ...args] = JSON.parse(key) as ReadonlyArray<string>
        return spawner.string(ChildProcess.make(file!, args, { forceKillAfter: "1 second" })).pipe(
          Effect.timeoutOrElse({
            duration: probeTimeout,
            orElse: () =>
              fail(
                "capture",
                new DevnetError.OperationTimeout({
                  operation: `${path.basename(file!)} ${args.join(" ")}`.trim(),
                  timeoutMillis: Duration.toMillis(probeTimeout)
                })
              )
          }),
          Effect.catchTag("PlatformError", (error) =>
            Effect.fail(fromPlatformError(error, {
              module: "Binary",
              method: "capture",
              binary: path.basename(file!),
              path: file
            }))),
          Effect.provideService(Clock.Clock, Clock.Clock.defaultValue())
        )
      },
      { capacity: 64, timeToLive: (exit) => Exit.isFailure(exit) ? Duration.zero : Duration.infinity }
    )

    const identityOf = Effect.fnUntraced(function*(file: string) {
      const info = yield* fs.stat(file)
      const mtime = Option.match(info.mtime, { onNone: () => 0, onSome: (date) => date.getTime() })
      return `${file}:${mtime}:${info.size}`
    })

    const run = (file: string, identity: string, args: ReadonlyArray<string>) =>
      Cache.get(outputs, JSON.stringify([file, identity, ...args]))

    const capture = (binary: Resolved, args: ReadonlyArray<string>) => run(binary.path, binary.identity, args)

    const executableName = (name: string) => globalThis.process.platform === "win32" ? `${name}.exe` : name

    const candidates = Effect.fnUntraced(function*(spec: Spec, explicit: string | undefined) {
      const name = executableName(spec.name)
      const env = yield* Config.option(Config.String(spec.env))
      const foundryDir = yield* Config.option(Config.String("FOUNDRY_DIR"))
      const home = yield* Config.option(Config.String("HOME"))
      const pathVariable = yield* Config.withDefault(Config.String("PATH"), "")

      const found: Array<Candidate> = []
      const searched: Array<string> = []
      if (explicit !== undefined) {
        found.push({ path: explicit, source: "explicit" })
        searched.push(explicit)
      }
      if (Option.isSome(env)) {
        found.push({ path: env.value, source: "env" })
        searched.push(`${spec.env}=${env.value}`)
      }
      if (spec.foundry) {
        const dirs = Arr.getSomes([
          Option.map(foundryDir, (dir) => path.join(dir, "bin")),
          Option.map(home, (dir) => path.join(dir, ".foundry", "bin"))
        ])
        for (const dir of dirs) {
          found.push({ path: path.join(dir, name), source: "foundry" })
          searched.push(path.join(dir, name))
        }
      }
      const delimiter = globalThis.process.platform === "win32" ? ";" : ":"
      for (const dir of pathVariable.split(delimiter).filter((dir) => dir !== "")) {
        found.push({ path: path.join(dir, name), source: "path" })
      }
      searched.push("PATH")
      return { found, searched }
    })

    const cacheDirectory = Effect.gen(function*() {
      const configured = yield* CacheDirectory
      if (configured !== undefined) return Option.some(configured)
      const fromEnv = yield* Config.option(Config.String("DEVNET_CACHE_DIR"))
      if (Option.isSome(fromEnv)) return fromEnv
      const xdg = yield* Config.option(Config.String("XDG_CACHE_HOME"))
      if (Option.isSome(xdg)) return Option.some(path.join(xdg.value, "devnet"))
      return Option.map(yield* Config.option(Config.String("HOME")), (home) => path.join(home, ".cache", "devnet"))
    })

    const downloadAllowed = Effect.fnUntraced(function*(explicit: boolean | undefined) {
      if (explicit !== undefined) return explicit
      const configured = yield* AllowDownload
      if (configured !== undefined) return configured
      return Option.getOrElse(yield* Config.option(Config.String("DEVNET_DOWNLOAD")), () => "") === "1"
    })

    // Returns the downloaded binary's path, or `undefined` when downloads are off or there is no asset for this
    // platform; both are recorded in `searched`.
    const downloadIfAllowed = Effect.fnUntraced(function*(
      spec: Spec,
      allow: boolean | undefined,
      searched: Array<string>
    ) {
      const configError = (cause: Config.ConfigError) =>
        new DevnetError.DevnetError({
          module: "Binary",
          method: "resolve",
          reason: new DevnetError.InvalidConfig({ path: "DEVNET_DOWNLOAD", description: cause.message })
        })
      if (spec.download === undefined || !(yield* Effect.mapError(downloadAllowed(allow), configError))) {
        return undefined
      }

      const platform = `${globalThis.process.platform}-${globalThis.process.arch}`
      const asset = spec.download.assets[platform]
      const root = yield* Effect.mapError(cacheDirectory, configError)
      if (asset === undefined || Option.isNone(root)) {
        searched.push(asset === undefined ? `download (no ${platform} asset)` : "download (no cache directory)")
        return undefined
      }

      searched.push(`download ${spec.download.version}`)
      return yield* BinaryDownload.download({
        name: spec.name,
        version: spec.download.version,
        asset,
        directory: path.join(root.value, spec.name, spec.download.version)
      }).pipe(
        Effect.provideService(HttpClient.HttpClient, httpClient),
        Effect.provideService(Digest.Digest, digest),
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.provideService(Path.Path, path),
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner)
      )
    })

    const resolve = Effect.fnUntraced(function*(spec: Spec, options?: {
      readonly explicit?: string | undefined
      readonly allowDownload?: boolean | undefined
    }) {
      const { found, searched } = yield* Effect.mapError(
        candidates(spec, options?.explicit),
        (cause) =>
          new DevnetError.DevnetError({
            module: "Binary",
            method: "resolve",
            reason: new DevnetError.InvalidConfig({ path: spec.env, description: cause.message })
          })
      )

      // The first candidate that exists wins; an explicit path or an environment variable that names a missing
      // file is an error rather than a reason to keep looking.
      let chosen: Candidate | undefined
      for (const candidate of found) {
        const exists = yield* Effect.orElseSucceed(fs.exists(candidate.path), () => false)
        if (exists) {
          chosen = candidate
          break
        }
        if (candidate.source === "explicit" || candidate.source === "env") break
      }
      if (
        chosen === undefined &&
        found.every((candidate) => candidate.source !== "explicit" && candidate.source !== "env")
      ) {
        const downloaded = yield* downloadIfAllowed(spec, options?.allowDownload, searched)
        if (downloaded !== undefined) chosen = { path: downloaded, source: "download" }
      }
      if (chosen === undefined) {
        return yield* fail("resolve", new DevnetError.BinaryNotFound({ binary: spec.name, searched, hint: spec.hint }))
      }

      const real = yield* Effect.orElseSucceed(fs.realPath(chosen.path), () => chosen.path)
      const identity = yield* Effect.mapError(
        identityOf(real),
        (error) => fromPlatformError(error, { module: "Binary", method: "resolve", binary: spec.name, path: real })
      )
      const output = yield* Effect.mapError(
        run(real, identity, spec.versionArgs),
        (error) =>
          error.reason._tag === "BinaryNotFound"
            ? new DevnetError.DevnetError({
              module: "Binary",
              method: "resolve",
              reason: new DevnetError.BinaryNotFound({
                binary: spec.name,
                searched: [real],
                hint: error.reason.hint === undefined ? spec.hint : `${error.reason.hint}; ${spec.hint}`,
                cause: error
              })
            })
            : error
      )

      const parsed = spec.parseVersion(output)
      if (Option.isNone(parsed)) {
        return yield* fail(
          "resolve",
          new DevnetError.VersionUnsupported({
            binary: spec.name,
            version: versionLine(output) || "unknown",
            required: SemVerRange.format(spec.range),
            hint: spec.hint
          })
        )
      }

      const { commit, text, version } = parsed.value
      if (!SemVerRange.matches(spec.range, version, { includePrerelease: true })) {
        return yield* fail(
          "resolve",
          new DevnetError.VersionUnsupported({
            binary: spec.name,
            version: SemVer.format(version),
            required: SemVerRange.format(spec.range),
            hint: spec.hint
          })
        )
      }
      if (SemVer.Order(version, parseSemVer(spec.tested).pipe(Option.getOrThrow)) > 0 && !warned.has(identity)) {
        warned.add(identity)
        yield* Effect.logWarning(`${spec.name} ${SemVer.format(version)} is newer than the tested ${spec.tested}`)
      }

      const resolved = Object.create(ResolvedProto)
      resolved.name = spec.name
      resolved.path = real
      resolved.version = version
      resolved.versionText = text
      resolved.commit = commit
      resolved.source = chosen.source
      resolved.identity = identity
      return resolved as Resolved
    })

    return Binary.of({ resolve, capture })
  })
)

/**
 * Finds a binary and checks its version with the `Binary` service.
 *
 * **Example** (Resolving anvil on Node)
 *
 * ```ts
 * import { NodeServices } from "@effect/platform-node"
 * import { Effect, Layer } from "effect"
 * import { Digest } from "effect/crypto"
 * import { FetchHttpClient } from "effect/http"
 * import { Binary } from "devnet/effect"
 *
 * const services = Binary.layer.pipe(
 *   Layer.provideMerge(Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer, Digest.layerWebCrypto))
 * )
 *
 * const anvil = await Effect.runPromise(Binary.resolve(Binary.anvil).pipe(Effect.provide(services)))
 * console.log(anvil.path, anvil.versionText)
 * ```
 *
 * @stability unstable
 * @category accessors
 * @since 0.0.1
 */
export const resolve = (spec: Spec, options?: {
  readonly explicit?: string | undefined
  readonly allowDownload?: boolean | undefined
}): Effect.Effect<Resolved, DevnetError.DevnetError, Binary> => Binary.use((binary) => binary.resolve(spec, options))

/**
 * Runs a resolved binary for its output with the `Binary` service, once per identity and arguments.
 *
 * **When to use**
 *
 * Use to read output that only changes with the binary, such as anvil's `--markdown-help`.
 *
 * @stability unstable
 * @category accessors
 * @since 0.0.1
 */
export const capture = (
  binary: Resolved,
  args: ReadonlyArray<string>
): Effect.Effect<string, DevnetError.DevnetError, Binary> => Binary.use((service) => service.capture(binary, args))
