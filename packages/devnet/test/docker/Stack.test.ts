import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Container from "devnet/effect/Container"
import * as Devnet from "devnet/effect/Devnet"
import * as Docker from "devnet/effect/Docker"
import * as Stack from "devnet/effect/Stack"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"

import { anvilServices } from "../anvil.test-utils.ts"
import { dockerServices, images } from "./docker.test-utils.ts"

const unique = (name: string) => `${name}${Math.random().toString(36).slice(2, 6)}`

const web = Container.make({
  name: "web",
  image: images.busybox,
  command: ["httpd", "-f", "-p", "8080", "-h", "/www"],
  files: { "/www/index.html": "served by web" },
  ports: { http: 8080 },
  readiness: Container.http("http")
})

// Healthy once its marker exists, a moment after it starts.
const db = Container.make({
  name: "db",
  image: images.busybox,
  command: ["sh", "-c", "sleep 1; touch /tmp/ready; exec sleep 600"],
  healthcheck: { test: ["CMD", "test", "-f", "/tmp/ready"], interval: "100 millis", retries: 100 }
})

const probe = Container.make({
  name: "probe",
  image: images.busybox,
  command: ["wget", "-q", "-O-", "http://web:8080/"],
  readiness: Container.completed
})

const startedAt = Effect.fnUntraced(function*(id: string) {
  const docker = yield* Docker.Docker
  return Date.parse((yield* docker.inspectContainer(id)).State.StartedAt)
})

describe("Stack", () => {
  layer(dockerServices, { timeout: "120 seconds", excludeTestServices: true })((it) => {
    it.effect("starts services in dependency order on one network and removes it all", () =>
      Effect.gen(function*() {
        const identifier = unique("shop")
        const stack = Stack.make(identifier, {
          services: { db, web, probe },
          dependsOn: { web: { db: "healthy" }, probe: { web: "started" } },
          env: ({ services }) => ({ probe: { TARGET: services.web.ports.http } })
        })
        const network = yield* Effect.scoped(Effect.gen(function*() {
          const handle = yield* Stack.run(stack)
          assert.isAbove(yield* startedAt(handle.services.web.id), yield* startedAt(handle.services.db.id))
          assert.strictEqual(yield* handle.services.probe.exited, 0)
          assert.strictEqual(handle.services.web.internal.http, "http://web:8080")
          return handle.network
        }))
        const docker = yield* Docker.Docker
        assert.deepStrictEqual(yield* docker.listNetworks({ "devnet.source": identifier }), [])
        assert.notInclude((yield* docker.listContainers({})).map((container) => container.Names.join()), network)
      }))

    it.effect("refuses a dependency cycle, naming it", () =>
      Effect.gen(function*() {
        const stack = Stack.make(unique("loop"), {
          services: { web, db },
          dependsOn: { web: { db: "started" }, db: { web: "started" } }
        })
        const exit = yield* Effect.exit(Effect.scoped(Stack.run(stack)))
        assert.isTrue(Exit.isFailure(exit))
        assert.include(String(Exit.isFailure(exit) ? exit.cause : ""), "dependency cycle among web, db")
      }))
  })

  const shop = Stack.make("explorer", { services: { web } })
  class WithStack extends Devnet.make("with-stack")
    .add({ l1: Chain.ethereum() })
    .enable(Stack.module(shop)({ chains: ["l1"] }))
  {}

  layer(Layer.provideMerge(Devnet.layer(WithStack), Layer.merge(dockerServices, anvilServices)), {
    timeout: "120 seconds",
    excludeTestServices: true
  })((it) => {
    it.effect("runs in a devnet, is described in its manifest and attaches without Docker", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(WithStack, "l1")
        const url = l1.explorer.services.web.ports.http
        assert.strictEqual(yield* Effect.promise(() => fetch(url).then((response) => response.text())), "served by web")

        const manifest = yield* Devnet.describe(WithStack)
        const attached = yield* Effect.gen(function*() {
          const chain = yield* Devnet.chain(WithStack, "l1")
          return chain.explorer.services.web.ports.http
        }).pipe(Effect.provide(Devnet.layerAttach(WithStack, manifest)))
        assert.strictEqual(attached, url)
      }))
  })
})
