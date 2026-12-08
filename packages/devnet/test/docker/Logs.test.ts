import { assert, describe, layer } from "@effect/vitest"
import * as Docker from "devnet/effect/Docker"
import * as Logs from "devnet/effect/Logs"
import * as Effect from "effect/Effect"

import { dockerServices, images, testLabel } from "./docker.test-utils.ts"

describe("Docker logs", () => {
  layer(dockerServices, { timeout: "60 seconds", excludeTestServices: true })((it) => {
    it.effect("splits stdout and stderr into devnet's buffer, redacted, and keeps them after the container exits", () =>
      Effect.gen(function*() {
        const docker = yield* Docker.Docker
        yield* docker.pull(images.alpine)
        const id = yield* docker.createContainer({
          Image: images.alpine,
          Cmd: ["sh", "-c", "echo out; echo err >&2; echo 'rpc https://user:hunter2@node.example/v1'"],
          Labels: testLabel()
        })
        yield* docker.startContainer(id)
        const logs = yield* Logs.make({ source: "logs-test" })
        yield* Docker.intoLogs(logs, docker.logs(id, { follow: true }))
        yield* docker.waitContainer(id)
        // After the exit, the Engine still serves the output.
        const again = yield* Logs.make({ source: "logs-test-again" })
        yield* Docker.intoLogs(again, docker.logs(id, { tail: 2 }))
        yield* docker.removeContainer(id)
        const lines = (yield* Logs.tail(logs)).map((line) => [line.stream, line.line])

        assert.deepInclude(lines, ["stdout", "out"])
        assert.deepInclude(lines, ["stderr", "err"])
        const url = lines.find(([, line]) => line.startsWith("rpc"))![1]
        assert.notInclude(url, "hunter2")
        assert.lengthOf(yield* Logs.tail(again), 2)
      }))
  })
})
