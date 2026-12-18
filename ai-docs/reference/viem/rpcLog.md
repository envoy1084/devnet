# devnet/viem/rpcLog

The last JSON-RPC calls of a devnet client, for failure reports and debugging.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Models](#models)

## Constructors

### createRpcLog

Since 0.0.1. Stability: unstable.

Creates an RPC log that keeps the last `size` calls (200 by default).

```ts
declare function createRpcLog(size?: number): RpcLog
```

## Models

### RpcEntry

Since 0.0.1. Stability: unstable.

One JSON-RPC call: its method, redacted parameters, timing and outcome.

```ts
interface RpcEntry {
  readonly id: number
  readonly method: string
  readonly params: string
  readonly startedAt: number
  readonly durationMs: number
  readonly outcome: "pending" | "ok" | "error" | "aborted"
  readonly error?: { readonly code?: number | undefined; readonly message: string } | undefined
}
```

**Members**

- `params`: As JSON, redacted (URLs reduced to their host) and cut to 2 KB.
- `startedAt`: `performance.now()` when the call started: monotonic, never the wall clock.

### RpcLog

Since 0.0.1. Stability: unstable.

A fixed-size log of the last calls, oldest first.

```ts
interface RpcLog {
  readonly entries: () => ReadonlyArray<RpcEntry>
  readonly tail: (count: number) => ReadonlyArray<RpcEntry>
  readonly clear: () => void
  readonly start: (method: string, params: unknown) => (
    outcome: "ok" | "error" | "aborted",
    error?: { readonly code?: number | undefined; readonly message: string } | undefined
  ) => void
}
```

**Members**

- `start`: Records the start of a call and returns the function that records its end.
