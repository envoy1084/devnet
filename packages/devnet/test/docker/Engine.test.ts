import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Docker from "devnet/effect/Docker"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"

describe("Docker Engine", () => {
  it.live("finds the socket, negotiates the API version and names the runtime", () =>
    Effect.gen(function*() {
      const docker = yield* Docker.Docker

      assert.match(docker.apiVersion, /^1\.\d+$/)
      assert.isTrue(Number(docker.apiVersion.split(".")[1]) >= 41)
      assert.notStrictEqual(docker.info.runtime, "unknown")
      assert.strictEqual(docker.info.os, "linux")
    }).pipe(Effect.provide(Docker.layer()), Effect.provide(NodeServices.layer)))

  it.live("fails with DockerUnavailable, listing the socket it tried, when nothing answers", () =>
    Effect.gen(function*() {
      const exit = yield* Effect.exit(
        Effect.provide(
          Effect.gen(function*() {
            return yield* Docker.Docker
          }),
          Docker.layer({ socket: "/nonexistent/docker.sock" })
        )
      )

      assert.isTrue(Exit.isFailure(exit))
      const reason = Exit.isFailure(exit)
        ? (exit.cause.reasons[0] as { readonly error: { readonly reason: { readonly tried: ReadonlyArray<string> } } })
          .error.reason
        : undefined
      assert.include(reason?.tried[0], "/nonexistent/docker.sock")
    }).pipe(Effect.provide(NodeServices.layer)))
})
