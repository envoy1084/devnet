# devnet/viem/actions/tracing

Tracing with Geth's `callTracer`: the tree of calls a transaction made, decoded with the chain's ABI registry
(labels, functions and their results, reverts, events), and printed as a tree.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions) · [Models](#models) · [Utils](#utils)

## Actions

### traceCall

Since 0.0.1. Stability: unstable.

Returns the call tree of a call run on the state of `block` (`"latest"` by default), without mining it, decoded
with the registry (and `abis`).

```ts
declare function traceCall(
  client: Client,
  parameters: {
    readonly request: TransactionRequest
    readonly block?: BlockTag | bigint | undefined
    readonly tracerConfig?: CallTracerConfig | undefined
    readonly stateOverride?: RpcStateOverride | undefined
    readonly abis?: ReadonlyArray<Abi> | undefined
  }
): Promise<CallTrace>
```

### traceTransaction

Since 0.0.1. Stability: unstable.

Returns the call tree of a mined transaction, decoded with the registry (and `abis`). A node without the tracer
fails with `TraceUnavailableError`.

**Details**

Other tracers are reachable through `client.request({ method: "debug_traceTransaction", … })`, which
`DevnetRpcSchema` types.

```ts
declare function traceTransaction(
  client: Client,
  parameters: {
    readonly hash: Hash
    readonly tracerConfig?: CallTracerConfig | undefined
    readonly abis?: ReadonlyArray<Abi> | undefined
  }
): Promise<CallTrace>
```

## Models

### CallTrace

Since 0.0.1. Stability: unstable.

One call frame of a `callTracer` trace, with its sub-calls and, when its contract's ABI is known, what it called,
returned, reverted with and emitted.

```ts
interface CallTrace {
  readonly type: string
  readonly from: Address
  readonly to?: Address | undefined
  readonly value?: bigint | undefined
  readonly gas: bigint
  readonly gasUsed: bigint
  readonly input: Hex
  readonly output?: Hex | undefined
  readonly error?: string | undefined
  readonly revertReason?: string | undefined
  readonly calls?: ReadonlyArray<CallTrace> | undefined
  readonly logs?: ReadonlyArray<{
    readonly address: Address
    readonly topics: ReadonlyArray<Hex>
    readonly data: Hex
    readonly decoded?: { readonly eventName: string; readonly args: unknown } | undefined
  }>
  readonly label?: string | undefined
  readonly call?: {
    readonly functionName: string
    readonly args: ReadonlyArray<unknown>
    readonly result?: unknown
  } | undefined
  readonly revert?: DecodedRevert | undefined
}
```

**Members**

- `type`: `"CALL"`, `"STATICCALL"`, `"DELEGATECALL"`, `"CREATE"`, …
- `label`: The label of `to` in the ABI registry.
- `call`: The function called, its arguments and (on success) its result, when `to`'s ABI is known.
- `revert`: The revert, decoded, when the frame failed with revert data.

### CallTracerConfig

Since 0.0.1. Stability: unstable.

Options of the `callTracer`.

```ts
interface CallTracerConfig {
  readonly onlyTopCall?: boolean | undefined
  readonly withLog?: boolean | undefined
}
```

## Utils

### deepestRevert

Since 0.0.1. Stability: unstable.

The frame a revert came from: from the root, the last failing sub-call, down to a failing frame with no failing
sub-call. `undefined` when the root did not fail.

```ts
declare function deepestRevert(trace: CallTrace): CallTrace | undefined
```

### formatTrace

Since 0.0.1. Stability: unstable.

Prints a trace as a tree, like `cast run`: gas, `Label::function(args)`, events, and how each frame ended.
Deterministic: no colours, no timing. `gas: false` leaves gas out, `logs: false` events, and frames deeper than
`maxDepth` print as `…`.

```ts
declare function formatTrace(
  trace: CallTrace,
  options?: {
    readonly gas?: boolean | undefined
    readonly logs?: boolean | undefined
    readonly maxDepth?: number | undefined
  }
): string
```

**Example** (A call that reverted)

```ts
import { formatTrace } from "devnet/viem"

const text = formatTrace({
  type: "CALL",
  from: "0x0000000000000000000000000000000000000001",
  to: "0x0000000000000000000000000000000000000002",
  label: "Vault",
  gas: BigInt(100000),
  gasUsed: BigInt(21500),
  input: "0xb6b55f25",
  error: "execution reverted",
  call: { functionName: "deposit", args: [BigInt(100)] },
  revert: { kind: "reason", reason: "paused" }
})
text // => "[21500] Vault::deposit(100)\n└─ ← [Revert] paused"
```

### getTrace

Since 0.0.1. Stability: unstable.

The trace `traceOnFailure` attached to a failed request, found anywhere in the error's cause chain.

```ts
declare function getTrace(error: unknown): CallTrace | undefined
```
