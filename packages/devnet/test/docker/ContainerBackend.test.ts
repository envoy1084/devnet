import { assert, describe, layer } from "@effect/vitest"
import * as Backend from "devnet/effect/Backend"
import * as Chain from "devnet/effect/Chain"
import * as Container from "devnet/effect/Container"
import * as Devnet from "devnet/effect/Devnet"
import * as Docker from "devnet/effect/Docker"
import * as Readiness from "devnet/effect/Readiness"
import * as Sidecar from "devnet/effect/Sidecar"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { parseEther } from "viem"

import { startAnvil } from "../anvil.test-utils.ts"
import { liveServices } from "../processes.test-utils.ts"
import { dockerServices, images } from "./docker.test-utils.ts"

const keyless = "0x000000000000000000000000000000000000dEaD"

class InDocker extends Devnet.make("in-docker").add({ box: Chain.ethereum({ backend: Container.anvil() }) }) {}

const services = Layer.mergeAll(
  Container.layerBackend.pipe(Layer.provide(Backend.layerProcess)),
  Container.layerSidecar().pipe(Layer.provide(Sidecar.layerProcess))
).pipe(Layer.provideMerge(Layer.merge(dockerServices, liveServices)))

const containersOf = Effect.fnUntraced(function*(chain: string) {
  const docker = yield* Docker.Docker
  return yield* docker.listContainers({ "devnet.chain": chain })
})

describe("Container backend", () => {
  layer(services, { timeout: "120 seconds", excludeTestServices: true })((it) => {
    it.effect("runs a chain's anvil in a container behind the same chain handle", () =>
      Effect.gen(function*() {
        yield* Effect.scoped(Effect.gen(function*() {
          const context = yield* Layer.build(Devnet.layer(InDocker))
          const box = yield* Devnet.chain(InDocker, "box").pipe(Effect.provideContext(context))
          assert.strictEqual(yield* box.use((client) => client.getChainId()), 31337)
          assert.lengthOf(yield* containersOf("box"), 1)

          yield* box.setBalance({ address: keyless, value: parseEther("1") })
          const snapshot = yield* box.snapshot
          yield* box.setBalance({ address: keyless, value: parseEther("5") })
          yield* box.revert(snapshot)
          assert.strictEqual(yield* box.use((client) => client.getBalance({ address: keyless })), parseEther("1"))
        }))
        assert.deepStrictEqual(yield* containersOf("box"), [])
      }))

    it.effect("reaches a chain on the host from a container", () =>
      Effect.gen(function*() {
        const address = yield* Docker.hostAddress
        // On a Linux engine the host is the bridge gateway, which a loopback-only anvil does not listen on.
        const host = address === "host.docker.internal" ? undefined : ["127.0.0.1", address] as const
        const anvil = yield* startAnvil(host === undefined ? {} : { options: { server: { host } } })
        const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] })
        const job = yield* Container.run(Container.make({
          name: "host-probe",
          image: images.busybox,
          command: [
            "wget",
            "-q",
            "-O-",
            "--header",
            "content-type: application/json",
            "--post-data",
            body,
            `http://${address}:${anvil.port}`
          ],
          readiness: Container.completed
        }))
        assert.strictEqual(yield* job.exited, 0)
      }))

    it.effect("runs a sidecar with an image as a container", () =>
      Effect.gen(function*() {
        const sidecars = yield* Sidecar.Sidecar
        const handle = yield* sidecars.run({
          name: "web-sidecar",
          image: { name: "busybox", tag: images.busybox.slice("busybox:".length) },
          command: { binary: "", args: (ports) => ["httpd", "-f", "-p", String(ports["http"]), "-h", "/"] },
          ports: { http: 8080 },
          endpoints: (ports, host) => ({ http: `http://${host}:${ports["http"]}` }),
          readiness: Readiness.http({ endpoint: "http", path: "/", status: 404 })
        })
        assert.strictEqual(handle.kind, "container")
        assert.notStrictEqual(handle.ports["http"], 8080)
        const status = yield* Effect.promise(() => fetch(handle.endpoints["http"]!).then((response) => response.status))
        assert.strictEqual(status, 404)
      }))
  })
})
