/**
 * @since 0.0.1
 */
import * as Digest from "effect/crypto/Digest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Stream from "effect/Stream"

import type * as Binary from "../Binary.ts"
import * as DevnetError from "../DevnetError.ts"
import * as FileLock from "./fileLock.ts"

type Asset = Binary.Download["assets"][string]

const checksumFile = ".sha256"

/**
 * Downloads a pinned asset into `directory`, verifies its sha256 and extracts its binary, then returns the binary's
 * path. A previous download with the same digest is reused without a request. Concurrent downloads of the same
 * directory, from any process, wait for one another through a lock.
 *
 * @internal
 */
export const download: (options: {
  readonly name: string
  readonly version: string
  readonly asset: Asset
  readonly directory: string
}) => Effect.Effect<
  string,
  DevnetError.DevnetError,
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient
  | Digest.Digest
  | ChildProcessSpawner.ChildProcessSpawner
> = Effect.fnUntraced(function*({ asset, directory, name, version }) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const digest = yield* Digest.Digest
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const host = new URL(asset.url).host
  const binary = path.join(directory, path.basename(asset.entry))
  const archive = `${directory}.partial`

  const failed = (stage: "Download" | "Checksum" | "Extract", fields?: {
    readonly expected?: string | undefined
    readonly actual?: string | undefined
    readonly cause?: unknown
  }) =>
    new DevnetError.DevnetError({
      module: "Binary",
      method: "resolve",
      reason: new DevnetError.BinaryDownloadFailed({ binary: name, version, host, stage, ...fields })
    })

  const installed = Effect.gen(function*() {
    const recorded = yield* fs.readFileString(path.join(directory, checksumFile))
    return recorded.trim() === asset.sha256 && (yield* fs.exists(binary))
  }).pipe(Effect.orElseSucceed(() => false))

  const fetchArchive = HttpClient.get(asset.url).pipe(
    Effect.flatMap(HttpClientResponse.filterStatusOk),
    Effect.flatMap((response) => Stream.run(response.stream, fs.sink(archive))),
    Effect.mapError((cause) => failed("Download", { cause }))
  )

  const extract = Effect.gen(function*() {
    const staging = yield* fs.makeTempDirectoryScoped({ directory: path.dirname(directory) })
    const exitCode = yield* spawner.exitCode(ChildProcess.make("tar", ["-xzf", archive, "-C", staging, asset.entry]))
    if (exitCode !== 0) return yield* failed("Extract", { cause: `tar exited with code ${exitCode}` })

    yield* fs.makeDirectory(directory, { recursive: true })
    yield* fs.chmod(path.join(staging, asset.entry), 0o755)
    yield* fs.rename(path.join(staging, asset.entry), binary)
    yield* fs.writeFileString(path.join(directory, checksumFile), asset.sha256)
  }).pipe(Effect.scoped, Effect.catchTag("PlatformError", (cause) => Effect.fail(failed("Extract", { cause }))))

  return yield* Effect.gen(function*() {
    yield* Effect.mapError(
      fs.makeDirectory(path.dirname(directory), { recursive: true }),
      (cause) => failed("Download", { cause })
    )
    yield* Effect.mapError(FileLock.acquire(`${directory}.lock`), (cause) => failed("Download", { cause }))
    if (yield* installed) return binary

    yield* Effect.ensuring(
      Effect.gen(function*() {
        yield* fetchArchive
        const bytes = yield* Effect.mapError(fs.readFile(archive), (cause) => failed("Download", { cause }))
        const actual = yield* digest.digestHex(Digest.sha256, bytes)
        if (actual !== asset.sha256) return yield* failed("Checksum", { expected: asset.sha256, actual })
        yield* extract
      }),
      Effect.ignore(fs.remove(archive, { force: true }))
    )
    return binary
  }).pipe(Effect.scoped)
})
