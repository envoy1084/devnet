import { assert, describe, layer } from "@effect/vitest"
import * as Docker from "devnet/effect/Docker"
import * as Effect from "effect/Effect"
import { spawnSync } from "node:child_process"
import * as Os from "node:os"

import { dockerServices, images } from "./docker.test-utils.ts"

describe("Docker sweep", () => {
  layer(dockerServices, { timeout: "120 seconds", excludeTestServices: true })((it) => {
    it.effect("removes the resources of a dead owner and of an expired session, never the current session's", () =>
      Effect.gen(function*() {
        const docker = yield* Docker.Docker
        yield* docker.pull(images.alpine)
        const suffix = Math.random().toString(36).slice(2, 8)
        const dead = spawnSync("true").pid!
        const base = {
          "devnet.owner-pid": String(process.pid),
          "devnet.host": Os.hostname(),
          "devnet.created": new Date().toISOString(),
          "devnet.ttl": "86400"
        }
        const orphaned = { ...base, "devnet.session": `orphaned-${suffix}`, "devnet.owner-pid": String(dead) }
        const expired = {
          ...base,
          "devnet.session": `expired-${suffix}`,
          "devnet.host": "another-machine",
          "devnet.created": new Date(Date.now() - 3_600_000).toISOString(),
          "devnet.ttl": "60"
        }
        const current = docker.labels("sweep-test")
        const container = (labels: Docker.Labels) =>
          docker.createContainer({ Image: images.alpine, Cmd: ["true"], Labels: labels })
        yield* container(orphaned)
        yield* docker.createNetwork(`devnet-orphaned-${suffix}`, orphaned)
        yield* docker.createVolume(`devnet-orphaned-${suffix}`, orphaned)
        yield* container(expired)
        const mine = yield* container(current)

        const preview = yield* Docker.sweep({ dryRun: true })
        const stillThere = (yield* docker.listContainers({ "devnet.session": orphaned["devnet.session"] })).length
        const report = yield* Docker.sweep()
        const left = (yield* docker.listContainers({ "devnet.session": orphaned["devnet.session"] })).length +
          (yield* docker.listContainers({ "devnet.session": expired["devnet.session"] })).length +
          (yield* docker.listNetworks({ "devnet.session": orphaned["devnet.session"] })).length +
          (yield* docker.listVolumes({ "devnet.session": orphaned["devnet.session"] })).length
        const kept = (yield* docker.listContainers({ "devnet.session": current["devnet.session"]! })).map((c) => c.Id)
        yield* docker.removeContainer(mine)

        assert.includeMembers([...preview.sessions], [orphaned["devnet.session"], expired["devnet.session"]])
        assert.strictEqual(stillThere, 1)
        assert.includeMembers([...report.sessions], [orphaned["devnet.session"], expired["devnet.session"]])
        assert.include(report.networks, `devnet-orphaned-${suffix}`)
        assert.include(report.volumes, `devnet-orphaned-${suffix}`)
        assert.strictEqual(left, 0)
        assert.deepStrictEqual(kept, [mine])
        assert.notInclude(report.sessions, current["devnet.session"])
        assert.deepStrictEqual(report.failures, [])
      }))
  })
})
