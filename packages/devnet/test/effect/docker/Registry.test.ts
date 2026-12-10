import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { tar } from "devnet/effect/internal/docker/archive"
import { localName, parseReference } from "devnet/effect/internal/docker/reference"
import { authHeader, resolveAuth } from "devnet/effect/internal/docker/registryAuth"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Redacted from "effect/Redacted"
import { execFileSync } from "node:child_process"

// Points DOCKER_CONFIG at `directory` until the scope closes.
const dockerConfig = (directory: string) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const previous = process.env["DOCKER_CONFIG"]
      process.env["DOCKER_CONFIG"] = directory
      return previous
    }),
    (previous) =>
      Effect.sync(() => {
        if (previous === undefined) delete process.env["DOCKER_CONFIG"]
        else process.env["DOCKER_CONFIG"] = previous
      })
  )

describe("Docker images and registries", () => {
  it("splits references into name, tag, digest and registry", () => {
    assert.deepStrictEqual(parseReference("alpine"), {
      name: "alpine",
      tag: undefined,
      digest: undefined,
      registry: "docker.io"
    })
    assert.deepStrictEqual(parseReference("ghcr.io/foundry-rs/foundry:v1.10.1@sha256:ab"), {
      name: "ghcr.io/foundry-rs/foundry",
      tag: "v1.10.1",
      digest: "sha256:ab",
      registry: "ghcr.io"
    })
    assert.strictEqual(parseReference("localhost:5000/app:1").registry, "localhost:5000")
    assert.strictEqual(localName(parseReference("alpine")), "alpine:latest")
    assert.strictEqual(localName(parseReference("alpine:3@sha256:ab")), "alpine@sha256:ab")
  })

  it.effect("reads credentials from a real docker config, Docker Hub under its index URL", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const directory = yield* fs.makeTempDirectoryScoped()
      yield* fs.writeFileString(
        path.join(directory, "config.json"),
        JSON.stringify({
          auths: {
            "https://index.docker.io/v1/": { auth: Buffer.from("me:hub-secret").toString("base64") },
            "ghcr.io": { identitytoken: "ghcr-token" }
          }
        })
      )
      yield* dockerConfig(directory)
      const hub = yield* resolveAuth("docker.io", undefined)
      const ghcr = yield* resolveAuth("ghcr.io", undefined)
      const none = yield* resolveAuth("quay.io", undefined)

      assert.deepInclude(hub as object, { username: "me", serveraddress: "docker.io" })
      assert.strictEqual(
        Redacted.value((hub as { readonly password: Redacted.Redacted<string> }).password),
        "hub-secret"
      )
      assert.strictEqual(String(hub), "[object Object]")
      assert.isTrue("identitytoken" in (ghcr as object))
      assert.isUndefined(none)
      const decoded = JSON.parse(Buffer.from(authHeader(hub!), "base64url").toString())
      assert.deepStrictEqual(decoded, { username: "me", password: "hub-secret", serveraddress: "docker.io" })
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)))

  it.effect("writes a tar archive the system tar reads, with its parent directories", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const directory = yield* fs.makeTempDirectoryScoped()
      const long = `/opt/${"a".repeat(60)}/${"b".repeat(60)}/file.txt`
      yield* fs.writeFile(
        path.join(directory, "x.tar"),
        tar({ "/etc/app/config.json": "{}", [long]: new Uint8Array([1, 2, 3]) })
      )
      const listing = execFileSync("tar", ["-tvf", path.join(directory, "x.tar")], { encoding: "utf8" })
      execFileSync("tar", ["-xf", path.join(directory, "x.tar"), "-C", directory])

      assert.include(listing, "etc/app/config.json")
      assert.strictEqual(yield* fs.readFileString(path.join(directory, "etc/app/config.json")), "{}")
      assert.deepStrictEqual([...(yield* fs.readFile(path.join(directory, long.slice(1))))], [1, 2, 3])
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)))
})
