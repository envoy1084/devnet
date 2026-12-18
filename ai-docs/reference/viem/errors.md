# devnet/viem/errors

Errors thrown by devnet's viem layer. They extend viem's `BaseError`, so code that handles viem errors handles
them too.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Errors](#errors) · [Models](#models)

## Errors

### ArtifactInvalidError

Since 0.0.1. Stability: unstable.

An artifact that cannot be used: a missing or malformed file, no creation bytecode, or an ABI that no longer matches
the one pinned for it.

```ts
class ArtifactInvalidError extends BaseError {
  override name = "ArtifactInvalidError"
  readonly path: string | undefined
  readonly issue: string

  constructor(
    parameters: { readonly path?: string | undefined; readonly issue: string; readonly cause?: Error | undefined }
  )
}
```

### ClientClosedError

Since 0.0.1. Stability: unstable.

A request through the client of a devnet that was stopped. The node's port may already belong to another
process, so the request is never sent.

```ts
class ClientClosedError extends BaseError {
  override name = "ClientClosedError"
  readonly chain: string

  constructor(parameters: { readonly chain: string; readonly method: string })
}
```

### DeployError

Since 0.0.1. Stability: unstable.

A deploy that could not happen as asked: the deterministic deployer is not on the chain, a CREATE2 deploy left no
code at its address, or an artifact cannot be etched (immutables its constructor would set, no runtime code).

```ts
class DeployError extends BaseError {
  override name = "DeployError"
  readonly kind: "DeployerMissing" | "NoCode" | "Immutables" | "NoRuntimeCode"
  readonly address: Address | undefined

  constructor(parameters: {
    readonly kind: "DeployerMissing" | "NoCode" | "Immutables" | "NoRuntimeCode"
    readonly message: string
    readonly address?: Address | undefined
    readonly hint?: string | undefined
  })
}
```

### DevnetActionError

Since 0.0.1. Stability: unstable.

A devnet action that could not do what was asked: a transaction that was never mined, an impersonation that
failed, or invalid parameters.

```ts
class DevnetActionError extends BaseError {
  override name = "DevnetActionError"
  readonly kind: "NotMined" | "Impersonation" | "InvalidParameters"

  constructor(parameters: {
    readonly kind: "NotMined" | "Impersonation" | "InvalidParameters"
    readonly message: string
    readonly hint?: string | undefined
    readonly cause?: Error | undefined
  })
}
```

### EngineUnsupportedError

Since 0.0.1. Stability: unstable.

A request for a method the chain's node does not have, such as an anvil cheat on the real Tempo node. It is never
sent.

```ts
class EngineUnsupportedError extends BaseError {
  override name = "EngineUnsupportedError"
  readonly method: string
  readonly engine: string

  constructor(parameters: { readonly method: string; readonly engine: string })
}
```

### FundingFailedError

Since 0.0.1. Stability: unstable.

`fundErc20` could not set the balance with any strategy.

```ts
class FundingFailedError extends BaseError {
  override name = "FundingFailedError"
  readonly token: Address
  readonly holder: Address
  readonly tried: ReadonlyArray<string>

  constructor(
    parameters: { readonly token: Address; readonly holder: Address; readonly tried: ReadonlyArray<string> }
  )
}
```

### InvalidInteropMessageError

Since 0.0.1. Stability: unstable.

An interop message the relayer's strict validation refused before it was sent: its identifier names a chain outside
the dependency set, or no log on the source chain matches it.

```ts
class InvalidInteropMessageError extends BaseError {
  override name = "InvalidInteropMessageError"
  readonly check:
    | "unknown-source-chain"
    | "not-in-dependency-set"
    | "log-missing"
    | "timestamp-mismatch"
    | "payload-mismatch"
  readonly messageHash: Hex

  constructor(parameters: {
    readonly check: InvalidInteropMessageError["check"]
    readonly messageHash: Hex
    readonly detail: string
  })
}
```

### MultipleTransactionsInBlockError

Since 0.0.1. Stability: unstable.

A block-level reading of a transaction's effect is not possible: other transactions share its block.

```ts
class MultipleTransactionsInBlockError extends BaseError {
  override name = "MultipleTransactionsInBlockError"
  readonly blockNumber: bigint
  readonly count: number

  constructor(parameters: { readonly blockNumber: bigint; readonly count: number })
}
```

### TraceUnavailableError

Since 0.0.1. Stability: unstable.

The node cannot trace: it lacks the `debug_` method or the tracer asked for.

```ts
class TraceUnavailableError extends BaseError {
  override name = "TraceUnavailableError"
  readonly method: string

  constructor(parameters: { readonly method: string; readonly cause?: Error | undefined })
}
```

### TransactionRevertedError

Since 0.0.1. Stability: unstable.

A transaction sent by `send` was mined and reverted. `frame` is the deepest failing call, decoded; it is
`undefined` when the transaction could not be traced, and the revert is still reported.

```ts
class TransactionRevertedError extends BaseError {
  override name = "TransactionRevertedError"
  readonly receipt: TransactionReceipt
  readonly frame: RevertFrame | undefined

  constructor(parameters: {
    readonly receipt: TransactionReceipt
    readonly frame: RevertFrame | undefined
    readonly cause?: Error | undefined
  })
}
```

### UnlinkedBytecodeError

Since 0.0.1. Stability: unstable.

Bytecode that still has library placeholders: the libraries it needs were not given, or a bare library name
matched several.

```ts
class UnlinkedBytecodeError extends BaseError {
  override name = "UnlinkedBytecodeError"
  readonly missing: ReadonlyArray<string>
  readonly ambiguous: ReadonlyArray<string>

  constructor(
    parameters: { readonly missing: ReadonlyArray<string>; readonly ambiguous?: ReadonlyArray<string> | undefined }
  )
}
```

## Models

### RevertFrame

Since 0.0.1. Stability: unstable.

The deepest call frame of a reverted transaction, decoded with the ABI registry.

```ts
interface RevertFrame {
  readonly to: Address
  readonly label: string | undefined
  readonly functionName: string | undefined
  readonly errorName: string | undefined
  readonly args: ReadonlyArray<unknown> | undefined
  readonly reason: string | undefined
  readonly data: Hex | undefined
  readonly depth: number
}
```

**Members**

- `to`: The contract that reverted.
- `label`: Its label in the ABI registry.
- `functionName`: The function called on it, when its ABI is registered.
- `errorName`: The custom error, `"Error"` or `"Panic"`, when the revert data decodes.
- `reason`: The message of `Error(string)`, or what a panic code means.
- `data`: The raw revert data.
- `depth`: How many calls deep the frame is; the transaction's own call is 0.
