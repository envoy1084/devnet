import { assert, describe, it } from "@effect/vitest"
import * as Logs from "devnet/effect/Logs"
import * as Ports from "devnet/effect/Ports"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as net from "node:net"

import { anvilBinary, provideNode, spawn } from "../processes.test-utils.ts"

// Holds a port for the rest of the scope, as another process would.
const occupy = (host: string) =>
  Effect.acquireRelease(
    Effect.callback<net.Server>((resume) => {
      const server = net.createServer()
      server.listen({ host, port: 0 }, () => resume(Effect.succeed(server)))
    }),
    (server) => Effect.callback<void>((resume) => void server.close(() => resume(Effect.void)))
  )

describe("Ports", () => {
  describe("parseListening", () => {
    it("reads the address from listening lines", () => {
      const cases: ReadonlyArray<readonly [string, Option.Option<{ readonly host: string; readonly port: number }>]> = [
        ["Listening on 127.0.0.1:58416", Option.some({ host: "127.0.0.1", port: 58416 })],
        ["Listening on [::1]:8545", Option.some({ host: "::1", port: 8545 })],
        ["Server listening at http://127.0.0.1:4337", Option.some({ host: "127.0.0.1", port: 4337 })],
        ["Listening on 0.0.0.0:0", Option.none()],
        ["Genesis Timestamp: 1767225600", Option.none()],
        ["", Option.none()]
      ]

      for (const [line, expected] of cases) {
        assert.deepStrictEqual(Ports.parseListening(line), expected, line)
      }
    })
  })

  describe("toUrl", () => {
    it("brackets IPv6 hosts and applies the scheme", () => {
      assert.strictEqual(Ports.toUrl({ host: "::1", port: Ports.Port(8545) }), "http://[::1]:8545")
      assert.strictEqual(Ports.toUrl({ host: "127.0.0.1", port: Ports.Port(1) }, { scheme: "ws" }), "ws://127.0.0.1:1")
    })
  })

  describe("Port", () => {
    it("accepts integers from 1 to 65535 only", () => {
      assert.isTrue(Ports.Port.is(1))
      assert.isTrue(Ports.Port.is(65535))
      assert.isFalse(Ports.Port.is(0))
      assert.isFalse(Ports.Port.is(65536))
      assert.isFalse(Ports.Port.is(80.5))
    })
  })

  describe("allocate", () => {
    it.live("returns distinct ports that can be bound", () =>
      Effect.gen(function*() {
        const ports = yield* Ports.Ports

        const allocated = yield* Effect.forEach(Array.from({ length: 32 }), () => ports.allocate(), {
          concurrency: "unbounded"
        })

        assert.strictEqual(new Set(allocated).size, 32)
        yield* Effect.forEach(allocated, (port) => ports.check(port), { discard: true })
      }).pipe(Effect.scoped, Effect.provide(Ports.layer)))
  })

  describe("check", () => {
    it.live("fails with PortUnavailable for a port another server holds", () =>
      Effect.gen(function*() {
        const server = yield* occupy("127.0.0.1")
        const port = (server.address() as net.AddressInfo).port

        const error = yield* Effect.flip((yield* Ports.Ports).check(port))

        assert.strictEqual(error.reason._tag, "PortUnavailable")
        assert.strictEqual(error.message, `port ${port} on 127.0.0.1 is in use`)
      }).pipe(Effect.scoped, Effect.provide(Ports.layer)))

    it.effect("rejects numbers that are not ports", () =>
      Effect.gen(function*() {
        const error = yield* Effect.flip((yield* Ports.Ports).check(70000))

        assert.strictEqual(error.reason._tag, "InvalidConfig")
      }).pipe(Effect.provide(Ports.layer)))
  })

  it.live("parseListening understands a real anvil started on port 0", () =>
    Effect.gen(function*() {
      const logs = yield* Logs.make({ source: "anvil" })
      const anvil = yield* spawn(anvilBinary, ["--port", "0", "--host", "127.0.0.1"])
      yield* Effect.forkScoped(Logs.pump(logs, anvil.stdout, { stream: "stdout" }))

      const listening = yield* logs.lines.pipe(
        Stream.map((line) => Ports.parseListening(line.line)),
        Stream.filter(Option.isSome),
        Stream.runHead,
        Effect.flatMap(Effect.fromOption),
        Effect.map((found) => found.value)
      )
      const response = yield* Effect.promise(() =>
        fetch(Ports.toUrl(listening), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] })
        }).then((response) => response.json())
      )

      assert.strictEqual(listening.host, "127.0.0.1")
      assert.deepStrictEqual(response, { jsonrpc: "2.0", id: 1, result: "0x7a69" })
    }).pipe(Effect.scoped, provideNode))
})
