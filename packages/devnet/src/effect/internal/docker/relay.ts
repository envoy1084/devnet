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

/**
 * Listens on `host` (a free port) and pipes every connection to `127.0.0.1:target`; the port it listens on. Closing
 * the scope stops listening and drops open connections.
 *
 * @internal
 */
export const relay = (host: string, target: number): Effect.Effect<number, DevnetError.DevnetError, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.callback<{ readonly server: Net.Server; readonly sockets: Set<Net.Socket> }, DevnetError.DevnetError>(
      (resume) => {
        const sockets = new Set<Net.Socket>()
        const server = Net.createServer((incoming) => {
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
        })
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
