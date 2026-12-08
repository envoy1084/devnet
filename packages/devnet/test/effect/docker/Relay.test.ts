import { assert, describe, it } from "@effect/vitest"
import { relay } from "devnet/effect/internal/docker/relay"
import * as Effect from "effect/Effect"
import * as Net from "node:net"

// An echo server on the loopback, for the scope.
const echo = Effect.acquireRelease(
  Effect.callback<Net.Server>((resume) => {
    const server = Net.createServer((socket) => socket.pipe(socket))
    server.listen({ host: "127.0.0.1", port: 0 }, () => resume(Effect.succeed(server)))
  }),
  (server) => Effect.callback<void>((resume) => void server.close(() => resume(Effect.void)))
)

const roundTrip = (port: number, text: string) =>
  Effect.callback<string>((resume) => {
    const socket = Net.connect({ host: "127.0.0.1", port }, () => socket.write(text))
    socket.once("data", (data) => {
      socket.destroy()
      resume(Effect.succeed(data.toString()))
    })
  })

describe("relay", () => {
  it.live("forwards connections to the loopback port until the scope closes", () =>
    Effect.gen(function*() {
      const server = yield* echo
      const target = (server.address() as Net.AddressInfo).port
      const port = yield* Effect.scoped(Effect.gen(function*() {
        const port = yield* relay("127.0.0.1", target)
        assert.notStrictEqual(port, target)
        assert.strictEqual(yield* roundTrip(port, "ping"), "ping")
        return port
      }))
      const refused = yield* Effect.callback<boolean>((resume) => {
        const socket = Net.connect({ host: "127.0.0.1", port })
        socket.once("error", () => resume(Effect.succeed(true)))
        socket.once("connect", () => {
          socket.destroy()
          resume(Effect.succeed(false))
        })
      })
      assert.isTrue(refused)
    }).pipe(Effect.scoped))
})
