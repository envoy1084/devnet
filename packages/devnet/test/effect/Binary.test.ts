import * as NodeServices from "@effect/platform-node/NodeServices"
import { assert, describe, it, layer } from "@effect/vitest"
import * as Binary from "devnet/effect/Binary"
import type * as DevnetError from "devnet/effect/DevnetError"
import * as ConfigProvider from "effect/ConfigProvider"
import * as Context from "effect/Context"
import * as Digest from "effect/crypto/Digest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Result from "effect/Result"
import * as SemVer from "effect/SemVer"
import * as SemVerRange from "effect/SemVerRange"
import * as http from "node:http"

import { fixture, spawnFixture } from "../processes.test-utils.ts"

const anvil1101 = `anvil Version: 1.10.1
Commit SHA: 7c15a1dd0ca75f2b4d6d7961ac55aacbe5cf6378
Build Timestamp: 2026-11-26T19:03:37.081103000Z (1795719817)
Build Profile: build
`

const anvil190 = `anvil Version: 1.9.0
Commit SHA: 6056c5845d34205a83cf7108042adb137325c9df
Build Timestamp: 2026-09-01T10:00:00.000000000Z (1788256800)
Build Profile: dist
`

const counter: Binary.Spec = {
  name: "counter",
  env: "DEVNET_COUNTER_BINARY",
  foundry: false,
  versionArgs: ["--version"],
  parseVersion: (output) =>
    Option.map(Option.fromNullishOr(/counter (\S+)/.exec(output)?.[1]), (text) => ({
      version: Result.getOrThrow(SemVer.parse(text)),
      text: output.trim(),
      commit: undefined
    })),
  range: Result.getOrThrow(SemVerRange.parse(">=1.0.0")),
  tested: "1.2.3",
  hint: "build the counter",
  download: undefined
}

// Runs with only the given environment, so tests never read or change the real one.
const withEnv = (env: Record<string, string>) => Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env)))

const platformServices = Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer, Digest.layerWebCrypto)

const services = Layer.provideMerge(Binary.layer, platformServices)

// The anvil installed on this machine, as the real environment resolves it.
const installedAnvil = Binary.resolve(Binary.anvil)

const counterIn = Effect.fnUntraced(function*(directory: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const file = path.join(directory, "counter.mjs")
  yield* fs.copyFile(fixture("counter"), file)
  yield* fs.chmod(file, 0o755)
  return file
})

const runs = Effect.fnUntraced(function*(directory: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  return Number(yield* fs.readFileString(path.join(directory, "count")))
})

describe("Binary", () => {
  describe("anvil", () => {
    it("parses the version and commit of anvil 1.10.1 and 1.9.0", () => {
      const current = Option.getOrThrow(Binary.anvil.parseVersion(anvil1101))
      const previous = Option.getOrThrow(Binary.anvil.parseVersion(anvil190))

      assert.strictEqual(SemVer.format(current.version), "1.10.1")
      assert.strictEqual(current.commit, "7c15a1dd0ca75f2b4d6d7961ac55aacbe5cf6378")
      assert.strictEqual(current.text, "anvil Version: 1.10.1")
      assert.strictEqual(SemVer.format(previous.version), "1.9.0")
      assert.isTrue(Option.isNone(Binary.anvil.parseVersion("forge Version: 1.10.1")))
    })

    it("supports 1.10.1 and newer only", () => {
      const supports = (version: string) =>
        SemVerRange.matches(Binary.anvil.range, Result.getOrThrow(SemVer.parse(version)))

      assert.isTrue(supports("1.10.1"))
      assert.isTrue(supports("1.11.0"))
      assert.isFalse(supports("1.9.0"))
      assert.isFalse(supports("1.10.0"))
    })
  })

  describe("resolve", () => {
    it.live("resolves an explicit path and reads version and commit", () =>
      Effect.gen(function*() {
        const installed = yield* installedAnvil

        const resolved = yield* Binary.resolve(Binary.anvil, { explicit: installed.path }).pipe(withEnv({}))

        assert.strictEqual(resolved.source, "explicit")
        assert.strictEqual(resolved.path, installed.path)
        assert.strictEqual(SemVer.format(resolved.version), "1.10.1")
        assert.match(resolved.commit ?? "", /^[0-9a-f]{40}$/)
        assert.strictEqual(resolved.versionText, "anvil Version: 1.10.1")
      }).pipe(Effect.provide(services)))

    it.live("the environment variable wins over the foundry directory and PATH", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const installed = yield* installedAnvil
        const fromEnv = yield* fs.makeTempDirectoryScoped()
        const foundry = yield* fs.makeTempDirectoryScoped()
        yield* fs.makeDirectory(path.join(foundry, "bin"))
        yield* fs.symlink(installed.path, path.join(fromEnv, "anvil"))
        yield* fs.symlink(installed.path, path.join(foundry, "bin", "anvil"))

        const resolved = yield* Binary.resolve(Binary.anvil).pipe(
          withEnv({
            DEVNET_ANVIL_BINARY: path.join(fromEnv, "anvil"),
            FOUNDRY_DIR: foundry,
            PATH: path.join(foundry, "bin")
          })
        )

        assert.strictEqual(resolved.source, "env")
        assert.strictEqual(resolved.path, installed.path)
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("the foundry directory is searched before PATH", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const installed = yield* installedAnvil
        const foundry = yield* fs.makeTempDirectoryScoped()
        const onPath = yield* fs.makeTempDirectoryScoped()
        yield* fs.makeDirectory(path.join(foundry, "bin"))
        yield* fs.symlink(installed.path, path.join(foundry, "bin", "anvil"))
        yield* fs.symlink(installed.path, path.join(onPath, "anvil"))

        const fromFoundry = yield* Binary.resolve(Binary.anvil).pipe(withEnv({ FOUNDRY_DIR: foundry, PATH: onPath }))
        const fromPath = yield* Binary.resolve(Binary.anvil).pipe(withEnv({ PATH: onPath }))

        assert.strictEqual(fromFoundry.source, "foundry")
        assert.strictEqual(fromPath.source, "path")
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("BinaryNotFound lists every searched location and the install hint", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped()

        const error = yield* Effect.flip(Binary.resolve(Binary.anvil).pipe(withEnv({ HOME: home, PATH: home })))

        assert.strictEqual(error.reason._tag, "BinaryNotFound")
        assert.strictEqual(
          error.message,
          `anvil not found (searched: ${home}/.foundry/bin/anvil, PATH); install it with: foundryup --install v1.10.1`
        )
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("an environment variable naming a missing file fails instead of falling back", () =>
      Effect.gen(function*() {
        const installed = yield* installedAnvil

        const error = yield* Effect.flip(
          Binary.resolve(Binary.anvil).pipe(
            withEnv({ DEVNET_ANVIL_BINARY: "/nonexistent/anvil", PATH: installed.path.replace(/\/anvil$/, "") })
          )
        )

        assert.strictEqual(error.reason._tag, "BinaryNotFound")
        assert.include(error.message, "DEVNET_ANVIL_BINARY=/nonexistent/anvil")
      }).pipe(Effect.provide(services)))

    it.live("a file that cannot be executed fails, and resolves once it can", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const installed = yield* installedAnvil
        const directory = yield* fs.makeTempDirectoryScoped()
        const copy = path.join(directory, "anvil")
        yield* fs.copyFile(installed.path, copy)
        yield* fs.chmod(copy, 0o644)

        const error = yield* Effect.flip(Binary.resolve(Binary.anvil, { explicit: copy }).pipe(withEnv({})))
        yield* fs.chmod(copy, 0o755)
        const resolved = yield* Binary.resolve(Binary.anvil, { explicit: copy }).pipe(withEnv({}))

        assert.strictEqual(error.reason._tag, "BinaryNotFound")
        assert.include(error.message, "not executable")
        assert.strictEqual(SemVer.format(resolved.version), "1.10.1")
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("a version outside the range fails with the install hint", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const directory = yield* fs.makeTempDirectoryScoped()
        const file = yield* counterIn(directory)
        yield* fs.writeFileString(path.join(directory, "version"), "0.9.0")

        const error = yield* Effect.flip(Binary.resolve(counter, { explicit: file }))

        const reason = error.reason as DevnetError.VersionUnsupported
        assert.strictEqual(reason._tag, "VersionUnsupported")
        assert.strictEqual(error.message, "counter 0.9.0 is not supported (requires >=1.0.0); build the counter")
      }).pipe(Effect.scoped, withEnv({}), Effect.provide(services)))
  })

  describe("capture", () => {
    it.live("runs a binary once per identity and arguments", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const directory = yield* fs.makeTempDirectoryScoped()
        const file = yield* counterIn(directory)

        const resolved = yield* Binary.resolve(counter, { explicit: file })
        const first = yield* Binary.capture(resolved, ["hello"])
        const second = yield* Binary.capture(resolved, ["hello"])
        yield* Binary.resolve(counter, { explicit: file })
        const afterCaching = yield* runs(directory)

        yield* fs.utimes(file, new Date(), new Date(Date.now() + 60_000))
        const replaced = yield* Binary.resolve(counter, { explicit: file })

        assert.strictEqual(first, "args hello\n")
        assert.strictEqual(second, first)
        assert.strictEqual(afterCaching, 2)
        assert.strictEqual(yield* runs(directory), 3)
        assert.notStrictEqual(replaced.identity, resolved.identity)
      }).pipe(Effect.scoped, withEnv({}), Effect.provide(services)))
  })

  describe("download", () => {
    const platform = `${globalThis.process.platform}-${globalThis.process.arch}`

    // Serves `archive` at /counter.tar.gz and counts the requests, until the scope closes.
    const serve = (archive: Uint8Array) =>
      Effect.acquireRelease(
        Effect.callback<{ readonly url: string; readonly requests: () => number; readonly server: http.Server }>(
          (resume) => {
            let requests = 0
            const server = http.createServer((_request, response) => {
              requests++
              response.end(archive)
            })
            server.listen({ host: "127.0.0.1", port: 0 }, () => {
              const { port } = server.address() as { readonly port: number }
              resume(
                Effect.succeed({ url: `http://127.0.0.1:${port}/counter.tar.gz`, requests: () => requests, server })
              )
            })
          }
        ),
        ({ server }) => Effect.callback<void>((resume) => void server.close(() => resume(Effect.void)))
      )

    // A release of the counter binary: an archive with `counter.mjs`, served locally, and its download table.
    const release = Effect.fnUntraced(function*(options?: { readonly sha256?: string | undefined }) {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const staging = yield* fs.makeTempDirectoryScoped()
      yield* counterIn(staging)
      const archivePath = path.join(staging, "counter.tar.gz")
      yield* ChildProcessSpawner.ChildProcessSpawner.use((spawner) =>
        spawner.exitCode(ChildProcess.make("tar", ["-czf", archivePath, "-C", staging, "counter.mjs"]))
      )
      const archive = yield* fs.readFile(archivePath)
      const digest = yield* Digest.Digest.use((service) => service.digestHex(Digest.sha256, archive))
      const server = yield* serve(archive)
      const spec: Binary.Spec = {
        ...counter,
        download: {
          version: "1.2.3",
          assets: { [platform]: { url: server.url, sha256: options?.sha256 ?? digest, entry: "counter.mjs" } }
        }
      }
      return { spec, requests: server.requests }
    })

    // Resolves with no installed binary, downloads allowed into `cache`, and a Binary layer of its own, as a
    // separate test worker would have.
    const resolveFresh = (spec: Binary.Spec, cache: string, empty: string) =>
      Binary.resolve(spec).pipe(
        Effect.provide(Binary.layer),
        Effect.provideService(Binary.CacheDirectory, cache),
        Effect.provideService(Binary.AllowDownload, true),
        withEnv({ PATH: empty })
      )

    it.live("verifies the sha256, installs the binary and reuses the download", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const cache = yield* fs.makeTempDirectoryScoped()
        const empty = yield* fs.makeTempDirectoryScoped()
        const { requests, spec } = yield* release()

        const first = yield* resolveFresh(spec, cache, empty)
        const second = yield* resolveFresh(spec, cache, empty)

        assert.strictEqual(first.source, "download")
        assert.strictEqual(SemVer.format(first.version), "1.2.3")
        assert.strictEqual(second.path, first.path)
        assert.strictEqual(requests(), 1)
      }).pipe(Effect.scoped, Effect.provide(platformServices)))

    it.live("a checksum mismatch fails with BinaryDownloadFailed and leaves no files behind", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const cache = yield* fs.makeTempDirectoryScoped()
        const empty = yield* fs.makeTempDirectoryScoped()
        const { spec } = yield* release({ sha256: "00".repeat(32) })

        const error = yield* Effect.flip(resolveFresh(spec, cache, empty))

        const reason = error.reason as DevnetError.BinaryDownloadFailed
        assert.strictEqual(reason._tag, "BinaryDownloadFailed")
        assert.strictEqual(reason.stage, "Checksum")
        assert.strictEqual(reason.host, "127.0.0.1:" + new URL(spec.download!.assets[platform]!.url).port)
        assert.deepStrictEqual(yield* fs.readDirectory(path.join(cache, "counter")), [])
      }).pipe(Effect.scoped, Effect.provide(platformServices)))

    it.live("two concurrent resolves download once", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const cache = yield* fs.makeTempDirectoryScoped()
        const empty = yield* fs.makeTempDirectoryScoped()
        const { requests, spec } = yield* release()

        const [first, second] = yield* Effect.all(
          [resolveFresh(spec, cache, empty), resolveFresh(spec, cache, empty)],
          {
            concurrency: 2
          }
        )

        assert.strictEqual(first.path, second.path)
        assert.strictEqual(requests(), 1)
      }).pipe(Effect.scoped, Effect.provide(platformServices)))

    it.live("a lock left by a process that is no longer running is broken", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const cache = yield* fs.makeTempDirectoryScoped()
        const empty = yield* fs.makeTempDirectoryScoped()
        const { spec } = yield* release()
        const finished = yield* Effect.scoped(Effect.tap(spawnFixture("printLines", ["0"]), (child) => child.exitCode))
        const lock = path.join(cache, "counter", "1.2.3.lock")
        yield* fs.makeDirectory(lock, { recursive: true })
        yield* fs.writeFileString(path.join(lock, "owner.json"), JSON.stringify({ pid: finished.pid, createdAt: 0 }))

        const resolved = yield* resolveFresh(spec, cache, empty)

        assert.strictEqual(resolved.source, "download")
        assert.isFalse(yield* fs.exists(lock))
      }).pipe(Effect.scoped, Effect.provide(platformServices)))

    it.live("downloads are off unless allowed", () =>
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const empty = yield* fs.makeTempDirectoryScoped()
        const { requests, spec } = yield* release()

        const error = yield* Effect.flip(
          Binary.resolve(spec).pipe(Effect.provide(Binary.layer), withEnv({ PATH: empty }))
        )

        assert.strictEqual(error.reason._tag, "BinaryNotFound")
        assert.strictEqual(requests(), 0)
      }).pipe(Effect.scoped, Effect.provide(platformServices)))
  })

  // Opt-in release check against GitHub (`DEVNET_DOWNLOAD_E2E=1`): the download of the pinned anvil is the shared
  // setup, built once before the test, so the test itself only checks what was installed.
  describe.skipIf(globalThis.process.env["DEVNET_DOWNLOAD_E2E"] !== "1")("pinned release", () => {
    class PinnedAnvil extends Context.Service<PinnedAnvil, Binary.Resolved>()("test/PinnedAnvil") {}

    const pinned = Layer.effect(
      PinnedAnvil,
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const cache = yield* fs.makeTempDirectoryScoped()
        const empty = yield* fs.makeTempDirectoryScoped()
        return yield* Binary.resolve(Binary.anvil).pipe(
          Effect.provideService(Binary.CacheDirectory, cache),
          Effect.provideService(Binary.AllowDownload, true),
          withEnv({ PATH: empty, HOME: empty })
        )
      })
    ).pipe(Layer.provide(services))

    layer(pinned, { timeout: "2 minutes", excludeTestServices: true })((it) => {
      it.effect("downloads, verifies and runs the pinned anvil", () =>
        Effect.gen(function*() {
          const resolved = yield* PinnedAnvil

          assert.strictEqual(resolved.source, "download")
          assert.strictEqual(SemVer.format(resolved.version), "1.10.1")
        }))
    })
  })
})
