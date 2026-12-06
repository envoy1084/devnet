/**
 * Ports of the processes a devnet runs.
 *
 * Nodes that can bind port 0 (anvil's `--port 0`) choose their own port, and devnet reads it from the line the node
 * prints once it listens, with `parseListening`: nothing is reserved in advance, so no other process can take the
 * port in between. `Ports` serves the processes that need a port number before they start, such as bundlers that
 * must be told where to listen.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Brand from "effect/Brand"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as net from "node:net"

import * as DevnetError from "./DevnetError.ts"

/**
 * A TCP port number, an integer from 1 to 65535.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Port = Brand.Branded<number, "Port">

/**
 * Brands a number as a `Port`, throwing when it is not an integer from 1 to 65535.
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const Port: Brand.Constructor<Port> = Brand.check<Port>(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: 65535 })
)

/**
 * The address a process listens on. IPv6 hosts are stored without brackets (`::1`).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Listening {
  readonly host: string
  readonly port: Port
}

const listeningLine = /\blistening (?:on|at) (?:[a-z]+:\/\/)?(\[[^\]]+\]|[^\s:/[\]]+):(\d+)/i

/**
 * Reads the address from the line a process prints once it listens.
 *
 * **Details**
 *
 * Understands anvil's `Listening on 127.0.0.1:58416` and `Listening on [::1]:8545`, and the
 * `listening at http://127.0.0.1:4337` form of HTTP servers. Other lines are `Option.none()`.
 *
 * **Example** (Reading anvil's bound port)
 *
 * ```ts import.meta.vitest
 * import { Option } from "effect"
 * import { Ports } from "devnet/effect"
 *
 * Option.map(Ports.parseListening("Listening on 127.0.0.1:58416"), (address) => address.port) // => Option.some(58416)
 * Ports.parseListening("Genesis Timestamp: 1767225600") // => Option.none()
 * ```
 *
 * @stability unstable
 * @category utilities
 * @since 0.0.1
 */
export const parseListening = (line: string): Option.Option<Listening> => {
  const match = listeningLine.exec(line)
  if (match === null) return Option.none()

  const port = Port.option(Number(match[2]))
  const host = match[1]!.replace(/^\[(.*)\]$/, "$1")
  return Option.map(port, (port) => ({ host, port }))
}

/**
 * Returns the URL of an address, with IPv6 hosts in brackets.
 *
 * **Example** (Building endpoint URLs)
 *
 * ```ts import.meta.vitest
 * import { Ports } from "devnet/effect"
 *
 * Ports.toUrl({ host: "::1", port: Ports.Port(8545) }) // => "http://[::1]:8545"
 * Ports.toUrl({ host: "127.0.0.1", port: Ports.Port(8545) }, { scheme: "ws" }) // => "ws://127.0.0.1:8545"
 * ```
 *
 * @stability unstable
 * @category utilities
 * @since 0.0.1
 */
export const toUrl = (listening: Listening, options?: { readonly scheme?: "http" | "ws" | undefined }): string => {
  const host = listening.host.includes(":") ? `[${listening.host}]` : listening.host
  return `${options?.scheme ?? "http"}://${host}:${listening.port}`
}

/**
 * The host devnet processes listen on unless told otherwise: `127.0.0.1`, never all interfaces.
 *
 * @stability unstable
 * @category references
 * @since 0.0.1
 */
export const LocalHost: Context.Reference<string> = Context.Reference<string>("devnet/Ports/LocalHost", {
  defaultValue: () => "127.0.0.1"
})

/**
 * Service that hands out ports for processes that need one before they start, and checks fixed ports.
 *
 * @see {@link layer} for the Node implementation
 *
 * @stability unstable
 * @category services
 * @since 0.0.1
 */
export class Ports extends Context.Service<Ports, {
  /**
   * Returns a free port on the host (`LocalHost` by default), reserved in this process until the scope closes.
   *
   * **Gotchas**
   *
   * Another process can still bind the port before the caller's process does; a launcher that sees `EADDRINUSE`
   * starts again with a fresh port.
   */
  readonly allocate: (
    options?: { readonly host?: string | undefined }
  ) => Effect.Effect<Port, DevnetError.DevnetError, Scope.Scope>
  /** Fails with `PortUnavailable` when the port cannot be bound on the host now. */
  readonly check: (
    port: number,
    options?: { readonly host?: string | undefined }
  ) => Effect.Effect<Port, DevnetError.DevnetError>
}>()("devnet/Ports") {}

// Ports handed out by `allocate` and not yet released, shared by every layer in the process so that two
// allocations never return the same port.
const reserved = new Set<number>()

const bind = (host: string, port: number) =>
  Effect.callback<number, Error>((resume) => {
    const server = net.createServer()
    server.once("error", (error) => resume(Effect.fail(error)))
    server.listen({ host, port, exclusive: true }, () => {
      const address = server.address()
      const bound = typeof address === "object" && address !== null ? address.port : port
      server.close(() => resume(Effect.succeed(bound)))
    })
  })

const unavailable = (method: string, host: string, port: number, cause: unknown) =>
  new DevnetError.DevnetError({
    module: "Ports",
    method,
    reason: new DevnetError.PortUnavailable({ host, port, cause })
  })

/**
 * Provides `Ports` with Node's `net` module.
 *
 * @stability unstable
 * @category layers
 * @since 0.0.1
 */
export const layer: Layer.Layer<Ports> = Layer.effect(
  Ports,
  Effect.gen(function*() {
    const localHost = yield* LocalHost

    const allocate = Effect.fnUntraced(function*(options?: { readonly host?: string | undefined }) {
      const host = options?.host ?? localHost
      let port = yield* Effect.mapError(bind(host, 0), (cause) => unavailable("allocate", host, 0, cause))
      // The OS may hand back a port this process reserved and released its socket for; ask again.
      while (reserved.has(port)) {
        port = yield* Effect.mapError(bind(host, 0), (cause) => unavailable("allocate", host, 0, cause))
      }

      reserved.add(port)
      yield* Effect.addFinalizer(() => Effect.sync(() => reserved.delete(port)))
      return Port(port)
    })

    const check = Effect.fnUntraced(function*(port: number, options?: { readonly host?: string | undefined }) {
      const host = options?.host ?? localHost
      const valid = yield* Port.option(port).pipe(
        Option.match({
          onNone: () =>
            Effect.fail(
              new DevnetError.DevnetError({
                module: "Ports",
                method: "check",
                reason: new DevnetError.InvalidConfig({ path: "port", description: `${port} is not a TCP port` })
              })
            ),
          onSome: Effect.succeed
        })
      )

      yield* Effect.mapError(bind(host, valid), (cause) => unavailable("check", host, valid, cause))
      return valid
    })

    return Ports.of({ allocate, check })
  })
)
