import { assert, describe, layer } from "@effect/vitest"
import * as Docker from "devnet/effect/Docker"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"

import { dockerServices, images, testLabel } from "./docker.test-utils.ts"

const reasonOf = (exit: Exit.Exit<unknown, unknown>) =>
  Exit.isFailure(exit)
    ? (exit.cause.reasons[0] as { readonly error: { readonly reason: Record<string, unknown> } }).error.reason
    : undefined

describe("Docker endpoints", () => {
  layer(dockerServices, { timeout: "120 seconds", excludeTestServices: true })((it) => {
    it.effect("creates, starts, inspects, stops, waits and removes a container: SIGTERM through init is 143", () =>
      Effect.gen(function*() {
        const docker = yield* Docker.Docker
        yield* docker.pull(images.alpine)
        const labels = testLabel()
        const id = yield* docker.createContainer({
          Image: images.alpine,
          Cmd: ["sleep", "60"],
          Labels: labels,
          HostConfig: { Init: true }
        })
        yield* docker.startContainer(id)
        const running = yield* docker.inspectContainer(id)
        yield* docker.stopContainer(id, { timeoutSeconds: 5 })
        const exitCode = yield* docker.waitContainer(id)
        yield* docker.removeContainer(id)
        const left = yield* docker.listContainers(labels)

        assert.isTrue(running.State.Running)
        assert.strictEqual(exitCode, 143)
        assert.deepStrictEqual(left, [])
      }))

    it.effect("a container that ignores SIGTERM is killed after the stop timeout: 137", () =>
      Effect.gen(function*() {
        const docker = yield* Docker.Docker
        const id = yield* docker.createContainer({
          Image: images.alpine,
          Cmd: ["sh", "-c", "trap '' TERM; sleep 60"],
          Labels: testLabel()
        })
        yield* docker.startContainer(id)
        yield* docker.stopContainer(id, { timeoutSeconds: 1 })
        const exitCode = yield* docker.waitContainer(id)
        yield* docker.removeContainer(id)

        assert.strictEqual(exitCode, 137)
      }))

    it.effect("a missing tag fails in the pull phase with the registry's message", () =>
      Effect.gen(function*() {
        const docker = yield* Docker.Docker
        const reason = reasonOf(yield* Effect.exit(docker.pull("alpine:devnet-no-such-tag")))

        assert.deepInclude(reason, { _tag: "ContainerFailed", phase: "pull", image: "alpine:devnet-no-such-tag" })
        assert.include(String(reason?.["detail"]), "not found")
      }))

    it.effect("concurrent pulls of one image both complete", () =>
      Effect.gen(function*() {
        const docker = yield* Docker.Docker
        yield* Effect.all([
          docker.pull(images.busybox, { policy: "always" }),
          docker.pull(images.busybox, { policy: "always" })
        ], { concurrency: "unbounded" })
        const never = yield* Effect.exit(docker.pull("busybox:devnet-absent", { policy: "never" }))

        assert.deepInclude(reasonOf(never), { phase: "pull", detail: "not present, and the pull policy is never" })
      }))

    it.effect("copies files into a container before it starts, and runs a command in it", () =>
      Effect.gen(function*() {
        const docker = yield* Docker.Docker
        const id = yield* docker.createContainer({
          Image: images.alpine,
          Cmd: ["sleep", "60"],
          Labels: testLabel(),
          HostConfig: { Init: true }
        })
        yield* docker.copyFiles(id, { "/etc/devnet/deep/config.json": "{\"ok\":true}\nsecond line\n" })
        yield* docker.startContainer(id)
        const read = yield* docker.exec(id, ["cat", "/etc/devnet/deep/config.json"])
        const failing = yield* docker.exec(id, ["sh", "-c", "echo oops >&2; exit 3"])
        yield* docker.removeContainer(id)

        assert.deepStrictEqual(read, { exitCode: 0, output: ["{\"ok\":true}", "second line"] })
        assert.deepStrictEqual(failing, { exitCode: 3, output: ["oops"] })
      }))

    it.effect("creates, lists and removes labelled networks and volumes", () =>
      Effect.gen(function*() {
        const docker = yield* Docker.Docker
        const labels = testLabel()
        const network = yield* docker.createNetwork(`devnet-test-${labels["devnet.test"]}`, labels)
        const volume = yield* docker.createVolume(`devnet-test-${labels["devnet.test"]}`, labels)
        const listed = [(yield* docker.listNetworks(labels)).length, (yield* docker.listVolumes(labels)).length]
        yield* docker.removeNetwork(network)
        yield* docker.removeVolume(volume)
        const after = [(yield* docker.listNetworks(labels)).length, (yield* docker.listVolumes(labels)).length]

        assert.deepStrictEqual(listed, [1, 1])
        assert.deepStrictEqual(after, [0, 0])
      }))
  })
})
