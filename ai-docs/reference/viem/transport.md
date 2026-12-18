# devnet/viem/transport

The viem transport of a devnet chain.

It sends JSON-RPC over HTTP like viem's `http` transport, with what tests need on top: no retries (a retry would
send a raw transaction twice and hide a crashed node), a log of the last calls with secrets redacted, abort
signals passed through to the request, and a guard that refuses every request once the devnet is stopped, since
its port may already belong to another node. `client.transport.devnet` is the handle with the chain's details.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Guards](#guards) · [Models](#models) · [Transports](#transports)

## Constructors

### makeTransportHandle

Since 0.0.1. Stability: unstable.

Creates the handle of a devnet transport for a node at `rpcUrl`.

**Details**

The handle owns the RPC log (200 calls by default) and the ABI registry. `onRequest` runs around every request;
the Effect side uses it for per-call spans.

```ts
declare function makeTransportHandle(
  parameters: {
    readonly rpcUrl: string
    readonly wsUrl?: string | undefined
    readonly chain: string
    readonly chainId: number
    readonly family?: Family | undefined
    readonly engine?: string | undefined
    readonly devnet?: string | undefined
    readonly registry?: AbiRegistry | undefined
    readonly logSize?: number | undefined
    readonly timeout?: number | undefined
    readonly onRequest?: RequestHook | undefined
  }
): TransportHandle
```

## Guards

### isDevnetTransport

Since 0.0.1. Stability: unstable.

Checks whether a client sends through a devnet transport.

```ts
declare function isDevnetTransport(client: Client): boolean
```

## Models

### DevnetTransport

Since 0.0.1. Stability: unstable.

A viem transport whose `value.devnet` is the chain's handle.

```ts
type DevnetTransport = Transport<"devnet", { readonly devnet: TransportHandle }>
```

### Family

Since 0.0.1. Stability: unstable.

The chain families of devnet, as `devnet/effect`'s `Family` names them.

```ts
type Family = "ethereum" | "opStack" | "base" | "tempo" | "monad" | "celo" | "custom"
```

### RequestHook

Since 0.0.1. Stability: unstable.

Runs around every request of a transport, for tracing; it must call `next` once.

```ts
type RequestHook = (
  call: { readonly method: string; readonly params?: unknown },
  next: () => Promise<unknown>
) => Promise<unknown>
```

### TransportHandle

Since 0.0.1. Stability: unstable.

What a devnet transport knows about its chain, on `client.transport.devnet`.

```ts
interface TransportHandle {
  readonly devnet: string | undefined
  readonly chain: string
  readonly chainId: number
  readonly family: Family
  readonly engine: string | undefined
  readonly rpcUrl: string
  readonly wsUrl: string | undefined
  readonly registry: AbiRegistry
  readonly rpcLog: RpcLog
  readonly closed: boolean
  readonly request: EIP1193RequestFn
  readonly inFlight: () => ReadonlyArray<string>
  readonly impersonations: Map<string, number>
  readonly feePayer: { current: LocalAccount | undefined }
  readonly close: () => void
  readonly guards: Array<(call: { readonly method: string; readonly params?: unknown }) => Promise<void>>
}
```

**Members**

- `devnet`: The devnet's identifier; `undefined` for a transport made on its own.
- `chain`: The chain's name in the devnet, such as `"app"`.
- `engine`: The node software when it is not anvil, such as `"tempo-node"`: anvil's methods are refused unsent.
- `inFlight`: The methods of the requests sent and not yet settled, oldest first.
- `impersonations`: How many times each address (lowercase) is impersonated, so nested impersonations stop once.
- `feePayer`: Tempo: the account that pays fees for this chain's transactions, client-side (`setFeePayer`); `undefined` leaves
  sponsorship to the node's `--tempo.fee-payer`.
- `close`: Stops the transport: every later request throws `ClientClosedError` without being sent.
- `guards`: Checks run on every request before it is sent; one that throws refuses the request. Modules add them, such as
  the relayer's strict interop validation.

## Transports

### devnetTransport

Since 0.0.1. Stability: unstable.

Creates the viem transport of a handle: no retries, the handle's request, and `value.devnet` set to the handle.

```ts
declare function devnetTransport(
  handle: TransportHandle,
  config?: { readonly timeout?: number | undefined; readonly traceOnFailure?: boolean | undefined }
): DevnetTransport
```

**Example** (A client on a devnet chain)

```ts
import { devnetTransport, makeTransportHandle } from "devnet/viem"
import { createTestClient, publicActions } from "viem"
import { foundry } from "viem/chains"

const handle = makeTransportHandle({ rpcUrl: "http://127.0.0.1:8545", chain: "l1", chainId: 31337 })
const client = createTestClient({ mode: "anvil", chain: foundry, transport: devnetTransport(handle), cacheTime: 0 })
  .extend(publicActions)

client.transport.devnet.rpcLog.tail(10)
```
