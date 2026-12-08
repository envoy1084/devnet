import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { candidates, contextHost, runtimeOf } from "devnet/effect/internal/docker/socket"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Crypto from "node:crypto"

const environment = (env: Record<string, string>, home = "/home/me") => ({ env, home, uid: 1000 })

describe("Docker socket discovery", () => {
  it.effect("tries the context, then the known sockets, each once", () =>
    Effect.gen(function*() {
      const list = yield* candidates({
        option: undefined,
        environment: environment({ XDG_RUNTIME_DIR: "/run/user/1000" }),
        context: { name: "orbstack", host: "unix:///home/me/.orbstack/run/docker.sock" }
      })

      assert.deepStrictEqual(list.map((candidate) => candidate.path), [
        "/home/me/.orbstack/run/docker.sock",
        "/var/run/docker.sock",
        "/home/me/.docker/run/docker.sock",
        "/home/me/.colima/default/docker.sock",
        "/home/me/.rd/docker.sock",
        "/run/user/1000/docker.sock",
        "/run/user/1000/podman/podman.sock"
      ])
      assert.strictEqual(list[0]!.source, "docker context orbstack")
    }))

  it.effect("a socket named by the option or DOCKER_HOST is the only one tried", () =>
    Effect.gen(function*() {
      const context = { name: "orbstack", host: "unix:///home/me/.orbstack/run/docker.sock" }
      const named = yield* candidates({
        option: "unix:///opt/docker.sock",
        environment: environment({ DOCKER_HOST: "unix:///var/run/docker.sock" }),
        context
      })
      const fromEnvironment = yield* candidates({
        option: "auto",
        environment: environment({ DOCKER_HOST: "unix:///srv/docker.sock" }),
        context
      })

      assert.deepStrictEqual(named, [{ path: "/opt/docker.sock", source: "the socket option" }])
      assert.deepStrictEqual(fromEnvironment, [{ path: "/srv/docker.sock", source: "DOCKER_HOST" }])
    }))

  it.effect("refuses a tcp:// host with a hint", () =>
    Effect.gen(function*() {
      const exit = yield* Effect.exit(
        candidates({
          option: undefined,
          environment: environment({ DOCKER_HOST: "tcp://10.0.0.2:2375" }),
          context: undefined
        })
      )

      assert.isTrue(Exit.isFailure(exit))
      const reason = Exit.isFailure(exit)
        ? (exit.cause.reasons[0] as { readonly error: { readonly reason: unknown } }).error.reason
        : undefined
      assert.deepInclude(reason as object, { _tag: "DockerUnavailable", detail: "unsupported-host" })
      assert.include(String((reason as Error).message), "unix sockets only")
    }))

  it.effect("reads the current context's endpoint from a real config directory", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const directory = yield* fs.makeTempDirectoryScoped()
      const digest = Crypto.createHash("sha256").update("colima").digest("hex")
      yield* fs.makeDirectory(path.join(directory, "contexts", "meta", digest), { recursive: true })
      yield* fs.writeFileString(path.join(directory, "config.json"), JSON.stringify({ currentContext: "colima" }))
      yield* fs.writeFileString(
        path.join(directory, "contexts", "meta", digest, "meta.json"),
        JSON.stringify({
          Name: "colima",
          Endpoints: { docker: { Host: "unix:///home/me/.colima/default/docker.sock" } }
        })
      )
      const fromConfig = yield* contextHost(environment({ DOCKER_CONFIG: directory }))
      const named = yield* contextHost(environment({ DOCKER_CONFIG: directory, DOCKER_CONTEXT: "default" }))

      assert.deepStrictEqual(fromConfig, { name: "colima", host: "unix:///home/me/.colima/default/docker.sock" })
      assert.isUndefined(named)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)))

  it("names the runtime from the socket and the Engine's components", () => {
    assert.strictEqual(
      runtimeOf("/Users/me/.orbstack/run/docker.sock", { platform: "", components: ["Engine"] }),
      "orbstack"
    )
    assert.strictEqual(
      runtimeOf("/var/run/docker.sock", { platform: "Docker Desktop 4.40", components: ["Engine"] }),
      "docker-desktop"
    )
    assert.strictEqual(runtimeOf("/run/podman/podman.sock", { platform: "", components: ["Podman Engine"] }), "podman")
    assert.strictEqual(
      runtimeOf("/var/run/docker.sock", { platform: "Docker Engine - Community", components: ["Engine"] }),
      "engine"
    )
  })
})
