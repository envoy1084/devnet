import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, tempo } from "devnet"
import { container, dockerInfo, startContainer, tempoNode } from "devnet/docker"
import { execFileSync } from "node:child_process"

import { images } from "../docker.test-utils.ts"

// Containers of any state labelled with this source.
const labelled = (source: string) =>
  execFileSync("docker", ["ps", "-aq", "--filter", `label=devnet.source=${source}`], { encoding: "utf8" }).trim()

describe("devnet/docker (Promise)", () => {
  it("runs a container until its await using block ends", async () => {
    const name = `promise-web-${Math.random().toString(36).slice(2, 6)}`
    {
      await using web = await startContainer(container({
        name,
        image: images.busybox,
        command: ["httpd", "-f", "-p", "8080", "-h", "/www"],
        files: { "/www/index.html": "from a promise" },
        ports: { http: 8080 }
      }))
      const body = await fetch(web.ports.http.url).then((response) => response.text())
      assert.strictEqual(body, "from a promise")
      assert.notStrictEqual(labelled(name), "")
    }
    assert.strictEqual(labelled(name), "")
  })

  it("rejects with the signal's reason when aborted during the start, leaving nothing", async () => {
    const name = `promise-aborted-${Math.random().toString(36).slice(2, 6)}`
    const controller = new AbortController()
    const reason = new Error("stop starting")
    const started = startContainer(
      container({ name, image: images.busybox, command: ["sleep", "60"], pull: "always" }),
      { signal: controller.signal }
    )
    controller.abort(reason)
    const rejection = await started.then(() => undefined, (error: unknown) => error)
    assert.strictEqual(rejection, reason)
    assert.strictEqual(labelled(name), "")
  })

  it("reports the Engine", async () => {
    const info = await dockerInfo()
    assert.isString(info.socket)
    assert.isString(info.serverVersion)
  })

  it("starts a devnet on the real Tempo node through createDevnet", async () => {
    await using devnet = await createDevnet(
      defineDevnet({ id: "promise-tempo-node", chains: { t: tempo({ backend: tempoNode() }) } }),
      { handleSignals: false }
    )
    assert.strictEqual(await devnet.t.client.getChainId(), 1337)
  })
})
