# devnet/effect/Ports

Ports of the processes a devnet runs.

Nodes that can bind port 0 (anvil's `--port 0`) choose their own port, and devnet reads it from the line the node
prints once it listens, with `parseListening`: nothing is reserved in advance, so no other process can take the
port in between. `Ports` serves the processes that need a port number before they start, such as bundlers that
must be told where to listen.

```ts
import { Ports } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Layers](#layers) · [Models](#models) · [References](#references) · [Services](#services) · [Utils](#utils)

## Constructors

### Port

Since 0.0.1. Stability: unstable.

Brands a number as a `Port`, throwing when it is not an integer from 1 to 65535.

```ts
declare function Port(unbranded: number): Port
```

## Layers

### layer

Since 0.0.1. Stability: unstable.

Provides `Ports` with Node's `net` module.

```ts
declare const layer: Layer.Layer<Ports>
```

## Models

### Listening

Since 0.0.1. Stability: unstable.

The address a process listens on. IPv6 hosts are stored without brackets (`::1`).

```ts
interface Listening {
  readonly host: string
  readonly port: Port
}
```

### Port (type)

Since 0.0.1. Stability: unstable.

A TCP port number, an integer from 1 to 65535.

```ts
type Port = Brand.Branded<number, "Port">
```

## References

### LocalHost

Since 0.0.1. Stability: unstable.

The host devnet processes listen on unless told otherwise: `127.0.0.1`, never all interfaces.

```ts
declare const LocalHost: Context.Reference<string>
```

## Services

### Ports

Since 0.0.1. Stability: unstable.

Service that hands out ports for processes that need one before they start, and checks fixed ports.

```ts
class Ports extends Context.Service<Ports, {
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
```

**See also**

- [`layer`](Ports.md#layer) for the Node implementation

## Utils

### parseListening

Since 0.0.1. Stability: unstable.

Reads the address from the line a process prints once it listens.

**Details**

Understands anvil's `Listening on 127.0.0.1:58416` and `Listening on [::1]:8545`, and the
`listening at http://127.0.0.1:4337` form of HTTP servers. Other lines are `Option.none()`.

```ts
declare function parseListening(line: string): Option.Option<Listening>
```

**Example** (Reading anvil's bound port)

```ts
import { Ports } from "devnet/effect"
import { Option } from "effect"

Option.map(Ports.parseListening("Listening on 127.0.0.1:58416"), (address) => address.port) // => Option.some(58416)
Ports.parseListening("Genesis Timestamp: 1767225600") // => Option.none()
```

### toUrl

Since 0.0.1. Stability: unstable.

Returns the URL of an address, with IPv6 hosts in brackets.

```ts
declare function toUrl(listening: Listening, options?: { readonly scheme?: "http" | "ws" | undefined }): string
```

**Example** (Building endpoint URLs)

```ts
import { Ports } from "devnet/effect"

Ports.toUrl({ host: "::1", port: Ports.Port(8545) }) // => "http://[::1]:8545"
Ports.toUrl({ host: "127.0.0.1", port: Ports.Port(8545) }, { scheme: "ws" }) // => "ws://127.0.0.1:8545"
```
