/**
 * A TCP relay from one host address to a port on the host's loopback, for as long as a scope lives. On a Linux
 * engine, containers reach the host through the bridge gateway, where a server bound to `127.0.0.1` does not listen.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import * as Net from "node:net"

import * as DevnetError from "../../DevnetError.ts"

const ipv4 = (address: string): number | undefined => {
  const parts = address.replace(/^::ffff:/, "").split(".")
  if (parts.length !== 4) return undefined
  const octets = parts.map(Number)
  if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) return undefined
  return ((octets[0]! << 24) | (octets[1]! << 16) | (octets[2]! << 8) | octets[3]!) >>> 0
}

/**
 * Whether an address is in an IPv4 subnet (`172.17.0.0/16`).
 *
 * @internal
 */
export const inSubnet = (address: string, subnet: string): boolean => {
  const [base, bits] = subnet.split("/")
  const ip = ipv4(address)
  const network = base === undefined ? undefined : ipv4(base)
  const size = Number(bits)
  if (ip === undefined || network === undefined || !Number.isInteger(size) || size < 0 || size > 32) return false
  const mask = size === 0 ? 0 : (0xffffffff << (32 - size)) >>> 0
  return (ip & mask) === (network & mask)
}

/**
 * Listens on `host` (a free port) and pipes every connection that `allow` accepts to `127.0.0.1:target`; the port it
 * listens on. Closing the scope stops listening and drops open connections.
 *
 * @internal
 */
export const relay = (
  host: string,
  target: number,
  allow: (address: string) => Promise<boolean>
): Effect.Effect<number, DevnetError.DevnetError, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.callback<{ readonly server: Net.Server; readonly sockets: Set<Net.Socket> }, DevnetError.DevnetError>(
      (resume) => {
        const sockets = new Set<Net.Socket>()
        const server = Net.createServer((incoming) => {
          sockets.add(incoming)
          incoming.on("close", () => sockets.delete(incoming))
          incoming.on("error", () => incoming.destroy())
          incoming.pause()
          void allow(incoming.remoteAddress ?? "").then((allowed) => {
            if (!allowed) return void incoming.destroy()
            pipe(incoming)
          }, () => incoming.destroy())
        })
        const pipe = (incoming: Net.Socket) => {
          const outgoing = Net.connect({ host: "127.0.0.1", port: target })
          for (const socket of [incoming, outgoing]) {
            sockets.add(socket)
            socket.on("close", () => sockets.delete(socket))
            // A reset on one side closes the other; the error itself is the peer's to report.
            socket.on("error", () => {
              incoming.destroy()
              outgoing.destroy()
            })
          }
          incoming.pipe(outgoing).pipe(incoming)
          incoming.resume()
        }
        server.once("error", (cause) =>
          resume(Effect.fail(
            new DevnetError.DevnetError({
              module: "Docker",
              method: "fromContainers",
              reason: new DevnetError.PortUnavailable({ host, port: 0, cause })
            })
          )))
        server.listen({ host, port: 0 }, () => resume(Effect.succeed({ server, sockets })))
      }
    ),
    ({ server, sockets }) =>
      Effect.callback<void>((resume) => {
        for (const socket of sockets) socket.destroy()
        server.close(() => resume(Effect.void))
      })
  ).pipe(Effect.map(({ server }) => (server.address() as Net.AddressInfo).port))
