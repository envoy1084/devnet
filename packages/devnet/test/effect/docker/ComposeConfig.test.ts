import { assert, describe, it } from "@effect/vitest"
import { hostNetworkServices, overrideFor, parseConfig, parsePort } from "devnet/effect/internal/docker/composeCli"
import * as fs from "node:fs"
import * as path from "node:path"

// Real `docker compose config --format json` output of the fixtures (Compose v5.5.0).
const fixture = (name: string) =>
  parseConfig(fs.readFileSync(path.join(import.meta.dirname, "..", "..", "fixtures", "compose", name), "utf8"))

describe("compose config", () => {
  it("reads the services, and the networks and volumes the project creates", () => {
    const config = fixture("compose.config.json")
    assert.deepStrictEqual(Object.keys(config.services), ["web", "worker"])
    assert.deepStrictEqual(config.networks, ["default"])
    assert.deepStrictEqual(config.volumes, ["cache"])
    assert.deepStrictEqual(hostNetworkServices(config), [])
  })

  it("finds services on the host network", () => {
    assert.deepStrictEqual(hostNetworkServices(fixture("host-network.config.json")), ["sniffer"])
  })

  it("labels every service, network and volume in the override", () => {
    const override = JSON.parse(
      overrideFor(fixture("compose.config.json"), (source) => ({ "devnet.source": source }), "app")
    )
    assert.deepStrictEqual(override, {
      services: {
        web: { labels: { "devnet.source": "app/web" } },
        worker: { labels: { "devnet.source": "app/worker" } }
      },
      networks: { default: { labels: { "devnet.source": "app" } } },
      volumes: { cache: { labels: { "devnet.source": "app" } } }
    })
  })

  it("reads the published port of `docker compose port`", () => {
    assert.deepStrictEqual(parsePort("127.0.0.1:49153\n"), { host: "127.0.0.1", port: 49153 })
    assert.deepStrictEqual(parsePort("[::]:8080\n0.0.0.0:8080\n"), { host: "::", port: 8080 })
    assert.strictEqual(parsePort(""), undefined)
  })
})
