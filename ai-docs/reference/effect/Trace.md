# devnet/effect/Trace

Traces and revert decoding as effects on a chain: the decoded call trees of `devnet/viem`, and `formatTrace` to
print them.

```ts
import { Trace } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Utils](#utils)

## Constructors

### call

Since 0.0.1. Stability: unstable.

The decoded call tree of a call run on the chain's state, without mining it.

```ts
declare function call(
  chain: Chain.Handle<string, any>,
  parameters: {
    readonly request: TransactionRequest
    readonly block?: BlockTag | bigint | undefined
    readonly stateOverride?: RpcStateOverride | undefined
    readonly abis?: ReadonlyArray<Abi> | undefined
  }
): Effect.Effect<CallTrace, DevnetError.DevnetError>
```

### transaction

Since 0.0.1. Stability: unstable.

The decoded call tree of a mined transaction.

```ts
declare function transaction(
  chain: Chain.Handle<string, any>,
  hash: Hash,
  options?: { readonly abis?: ReadonlyArray<Abi> | undefined }
): Effect.Effect<CallTrace, DevnetError.DevnetError>
```

## Utils

### decodeRevert

Since 0.0.1. Stability: unstable.

Decodes the revert in an error (a `DevnetError` too) or revert data, with the chain's registry; `None` when there
is no revert data. Offline unless `lookup` is passed.

```ts
declare function decodeRevert(
  chain: Chain.Handle<string, any>,
  errorOrData: unknown,
  options?: { readonly abis?: ReadonlyArray<Abi> | undefined; readonly lookup?: SignatureLookup | undefined }
): Effect.Effect<Option.Option<DecodedRevert>, DevnetError.DevnetError>
```

### format

Since 0.0.1. Stability: unstable.

Prints a trace as a tree; see `formatTrace` in `devnet/viem`.

```ts
declare function format(
  trace: CallTrace,
  options?: {
    readonly gas?: boolean | undefined
    readonly logs?: boolean | undefined
    readonly maxDepth?: number | undefined
  }
): string
```
