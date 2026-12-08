import { assert, describe, layer } from "@effect/vitest"
import * as Compose from "devnet/effect/Compose"
import * as Docker from "devnet/effect/Docker"
import * as Logs from "devnet/effect/Logs"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Stream from "effect/Stream"
import * as path from "node:path"

import { dockerServices } from "./docker.test-utils.ts"

const fixture = (name: string) => path.join(import.meta.dirname, "..", "fixtures", "compose", name)

describe("Compose", () => {
  layer(dockerServices, { timeout: "180 seconds", excludeTestServices: true })((it) => {
    it.effect("starts a project until healthy, reads its port and logs, and takes it all down", () =>
      Effect.gen(function*() {
        const project = yield* Effect.scoped(Effect.gen(function*() {
          const handle = yield* Compose.run(
            Compose.make("compose", { files: [fixture("compose.yaml")], ports: { web: ["web", 8080] } })
          )
          assert.strictEqual(handle.ports.web.host, "127.0.0.1")
          const body = yield* Effect.promise(() => fetch(handle.ports.web.url).then((response) => response.text()))
          assert.strictEqual(body.trim(), "compose web")
          const line = yield* handle.logs.lines.pipe(
            Stream.filter((entry) => entry.line.includes("worker up")),
            Stream.runHead
          )
          assert.isTrue(line._tag === "Some")
          assert.isTrue(Logs.isLogs(handle.logs))
          return handle.project
        }))
        const docker = yield* Docker.Docker
        assert.deepStrictEqual(yield* docker.listContainers({ "com.docker.compose.project": project }), [])
        assert.deepStrictEqual(yield* docker.listNetworks({ "com.docker.compose.project": project }), [])
        assert.deepStrictEqual(yield* docker.listVolumes({ "com.docker.compose.project": project }), [])
      }))

    it.effect("refuses a service on the host network", () =>
      Effect.gen(function*() {
        const exit = yield* Effect.exit(Effect.scoped(Compose.run(
          Compose.make("hostnet", { files: [fixture("host-network.yaml")] })
        )))
        assert.isTrue(Exit.isFailure(exit))
        assert.include(String(Exit.isFailure(exit) ? exit.cause : ""), "network_mode: host")
      }))
  })
})
