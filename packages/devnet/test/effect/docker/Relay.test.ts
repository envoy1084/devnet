import { assert, describe, it } from "@effect/vitest"
import { inSubnet, relay } from "devnet/effect/internal/docker/relay"
import * as Effect from "effect/Effect"
import * as net from "node:net"

// A TCP server that answers every connection with "pong".
const pong = Effect.acquireRelease(
  Effect.callback<net.Server>((resume) => {
    const server = net.createServer((socket) => socket.end("pong"))
    server.listen({ host: "127.0.0.1", port: 0 }, () => resume(Effect.succeed(server)))
  }),
  (server) => Effect.callback<void>((resume) => void server.close(() => resume(Effect.void)))
)

// What a client reads from `port` before the connection closes.
const read = (port: number) =>
  Effect.promise(() =>
    new Promise<string>((resolve) => {
      let text = ""
      const socket = net.connect({ host: "127.0.0.1", port })
      socket.on("data", (chunk) => (text += chunk))
      socket.on("close", () => resolve(text))
      socket.on("error", () => resolve(text))
    })
  )

describe("docker relay", () => {
  it("matches IPv4 subnets, mapped addresses included", () => {
    assert.isTrue(inSubnet("172.17.0.2", "172.17.0.0/16"))
    assert.isTrue(inSubnet("::ffff:172.18.3.4", "172.18.0.0/16"))
    assert.isFalse(inSubnet("172.19.0.2", "172.18.0.0/16"))
    assert.isFalse(inSubnet("fe80::1", "172.17.0.0/16"))
    assert.isFalse(inSubnet("10.0.0.1", "not-a-subnet"))
  })

  it.effect("pipes the connections it allows and drops the others", () =>
    Effect.gen(function*() {
      const server = yield* pong
      const target = (server.address() as net.AddressInfo).port
      const allowed = yield* relay("127.0.0.1", target, async () => true)
      const refused = yield* relay("127.0.0.1", target, async (address) => inSubnet(address, "172.17.0.0/16"))

      assert.strictEqual(yield* read(allowed), "pong")
      assert.strictEqual(yield* read(refused), "")
    }).pipe(Effect.scoped))
})
