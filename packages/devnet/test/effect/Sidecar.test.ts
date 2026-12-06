import { assert, describe, it } from "@effect/vitest"
import type * as DevnetError from "devnet/effect/DevnetError"
import * as Readiness from "devnet/effect/Readiness"
import * as Sidecar from "devnet/effect/Sidecar"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as net from "node:net"

import { fixture, isAlive, liveServices } from "../processes.test-utils.ts"

const services = Layer.provideMerge(Sidecar.layerProcess, liveServices)

const health = (url: string) => Effect.promise(() => fetch(new URL("/health", url)).then((response) => response.status))

const post = (url: string, path: string) =>
  Effect.promise(() => fetch(new URL(path, url), { method: "POST" }).then((response) => response.text()))

// The RPC server fixture as a sidecar with one port named "rpc".
const server = (
  mode: Sidecar.PortMode,
  options: { readonly args?: (ports: Record<string, number>) => ReadonlyArray<string> } = {}
): Sidecar.Spec => ({
  name: "rpcServer",
  command: {
    binary: globalThis.process.execPath,
    args: (
      ports
    ) => [
      fixture("rpcServer"),
      ...(options.args?.(ports) ?? (ports["rpc"] === undefined ? [] : ["--port", String(ports["rpc"])]))
    ]
  },
  ports: { rpc: mode },
  endpoints: (ports, host) => ({ rpc: `http://${host}:${ports["rpc"]}` }),
  readiness: Readiness.http({ endpoint: "rpc", path: "/health" })
})

const occupy = Effect.acquireRelease(
  Effect.callback<net.Server>((resume) => {
    const server = net.createServer()
    server.listen({ host: "127.0.0.1", port: 0 }, () => resume(Effect.succeed(server)))
  }),
  (server) => Effect.callback<void>((resume) => void server.close(() => resume(Effect.void)))
)

describe("Sidecar", () => {
  it.live("allocates ports, passes them to the command and builds endpoints on localhost", () =>
    Effect.gen(function*() {
      const sidecar = yield* Sidecar.Sidecar

      const handle = yield* sidecar.run(server("allocate"))

      assert.strictEqual(handle.endpoints["rpc"], `http://127.0.0.1:${handle.ports["rpc"]}`)
      assert.strictEqual(yield* health(handle.endpoints["rpc"]!), 200)
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("discovers a port from the listening line", () =>
    Effect.gen(function*() {
      const sidecar = yield* Sidecar.Sidecar

      const handle = yield* sidecar.run(server("discover"))

      assert.isAbove(handle.ports["rpc"]!, 0)
      assert.strictEqual(yield* health(handle.endpoints["rpc"]!), 200)
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("fails with PortUnavailable when a fixed port is taken", () =>
    Effect.gen(function*() {
      const sidecar = yield* Sidecar.Sidecar
      const taken = (yield* occupy).address() as net.AddressInfo

      const error = yield* Effect.flip(sidecar.run(server(taken.port)))

      assert.strictEqual(error.reason._tag, "PortUnavailable")
      assert.strictEqual(error.module, "Sidecar")
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("fails with PortUnavailable, without retrying, when the child reports its port in use", () =>
    Effect.gen(function*() {
      const sidecar = yield* Sidecar.Sidecar
      const taken = (yield* occupy).address() as net.AddressInfo

      const error = yield* Effect.flip(sidecar.run(server("allocate", { args: () => ["--port", String(taken.port)] })))

      const reason = error.reason as DevnetError.PortUnavailable
      assert.strictEqual(reason._tag, "PortUnavailable")
      assert.strictEqual(reason.port, taken.port)
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("a crash after readiness surfaces through crashed", () =>
    Effect.gen(function*() {
      const sidecar = yield* Sidecar.Sidecar
      const handle = yield* sidecar.run(
        server("allocate", { args: (ports) => ["--port", String(ports["rpc"]), "--exit-code", "4"] })
      )

      yield* post(handle.endpoints["rpc"]!, "/exit")
      const error = yield* Effect.flip(handle.crashed)

      assert.strictEqual((error.reason as DevnetError.ProcessCrashed).exitCode, 4)
    }).pipe(Effect.scoped, Effect.provide(services)))

  describe("restartable", () => {
    it.live("restart stops the old process and returns a fresh ready handle", () =>
      Effect.gen(function*() {
        const sidecar = yield* Sidecar.restartable(server("allocate"))
        const before = yield* sidecar.current

        const after = yield* sidecar.restart

        assert.notStrictEqual(after.pid, before.pid)
        assert.isFalse(isAlive(before.pid!))
        assert.strictEqual(yield* health(after.endpoints["rpc"]!), 200)
        assert.strictEqual(yield* sidecar.current, after)
      }).pipe(Effect.scoped, Effect.provide(services)))

    it.live("closing the scope stops the current sidecar", () =>
      Effect.gen(function*() {
        const pid = yield* Effect.scoped(Effect.gen(function*() {
          const sidecar = yield* Sidecar.restartable(server("allocate"))
          return (yield* sidecar.restart).pid!
        }))

        assert.isFalse(isAlive(pid))
      }).pipe(Effect.provide(services)))
  })
})
