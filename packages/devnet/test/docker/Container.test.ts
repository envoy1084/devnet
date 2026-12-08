import { assert, describe, layer } from "@effect/vitest"
import * as Container from "devnet/effect/Container"
import * as Docker from "devnet/effect/Docker"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"

import { dockerServices, images } from "./docker.test-utils.ts"

const unique = (name: string) => `${name}-${Math.random().toString(36).slice(2, 8)}`

const leftovers = Effect.fnUntraced(function*(name: string) {
  const docker = yield* Docker.Docker
  return yield* docker.listContainers({ "devnet.source": name })
})

const failureOf = <A, E>(exit: Exit.Exit<A, E>) => {
  assert.isTrue(Exit.isFailure(exit))
  const error = Exit.isFailure(exit) ? exit.cause.reasons.find((reason) => reason._tag === "Fail") : undefined
  return (error as { readonly error: { readonly reason: Record<string, unknown> } } | undefined)?.error.reason
}

describe("Container", () => {
  layer(dockerServices, { timeout: "120 seconds", excludeTestServices: true })((it) => {
    it.effect("serves http once ready, and leaves nothing labelled after the scope", () =>
      Effect.gen(function*() {
        const name = unique("web")
        const web = Container.make({
          name,
          image: images.busybox,
          command: ["httpd", "-f", "-p", "8080", "-h", "/www"],
          files: { "/www/index.html": "hello from devnet" },
          ports: { http: 8080 },
          readiness: Container.http("http")
        })
        const body = yield* Effect.scoped(Effect.gen(function*() {
          const handle = yield* Container.run(web)
          assert.strictEqual(handle.ports.http.host, "127.0.0.1")
          assert.strictEqual(handle.internal.http, `http://${name}:8080`)
          return yield* Effect.promise(() => fetch(handle.ports.http.url).then((response) => response.text()))
        }))
        assert.strictEqual(body, "hello from devnet")
        assert.deepStrictEqual(yield* leftovers(name), [])
      }))

    it.effect("fails with the exit code and output of a container that exits while starting", () =>
      Effect.gen(function*() {
        const name = unique("crash")
        const exit = yield* Effect.exit(Effect.scoped(Container.run(Container.make({
          name,
          image: images.busybox,
          command: ["sh", "-c", "echo boom; exit 3"],
          ports: { http: 8080 },
          readiness: Container.http("http")
        }))))
        const reason = failureOf(exit)
        assert.strictEqual(reason?._tag, "ContainerFailed")
        assert.strictEqual(reason?.phase, "exited")
        assert.strictEqual(reason?.exitCode, 3)
        assert.include(reason?.logs, "boom")
        assert.deepStrictEqual(yield* leftovers(name), [])
      }))

    it.effect("fails when the health check reports unhealthy", () =>
      Effect.gen(function*() {
        const name = unique("sick")
        const exit = yield* Effect.exit(Effect.scoped(Container.run(Container.make({
          name,
          image: images.busybox,
          command: ["sleep", "60"],
          healthcheck: { test: ["CMD", "false"], interval: "100 millis", retries: 1 }
        }))))
        const reason = failureOf(exit)
        assert.strictEqual(reason?._tag, "ContainerFailed")
        assert.strictEqual(reason?.phase, "unhealthy")
        assert.deepStrictEqual(yield* leftovers(name), [])
      }))

    it.effect("fails with StartupTimeout when readiness never passes", () =>
      Effect.gen(function*() {
        const name = unique("slow")
        const exit = yield* Effect.exit(Effect.scoped(Container.run(Container.make({
          name,
          image: images.busybox,
          command: ["sh", "-c", "echo waiting; sleep 60"],
          readiness: Container.log(/never printed/),
          startupTimeout: "1 second"
        }))))
        const reason = failureOf(exit)
        assert.strictEqual(reason?._tag, "StartupTimeout")
        assert.deepStrictEqual(yield* leftovers(name), [])
      }))

    it.effect("runs a one-shot job to completion", () =>
      Effect.gen(function*() {
        const code = yield* Effect.scoped(Effect.gen(function*() {
          const job = yield* Container.run(Container.make({
            name: unique("job"),
            image: images.busybox,
            command: ["true"],
            readiness: Container.completed
          }))
          return yield* job.exited
        }))
        assert.strictEqual(code, 0)
      }))
  })
})
