# devnet/viem/signatures

Looking up unknown selectors in a public signature database: opt-in (decoding is offline unless one is passed),
batched, and cached, positive and negative results alike.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constants](#constants) · [Constructors](#constructors) · [Models](#models)

## Constants

### sourcifySignatureEndpoint

Since 0.0.1. Stability: unstable.

Sourcify's signature database, the default endpoint of `signatureLookup`.

```ts
const sourcifySignatureEndpoint = "https://api.4byte.sourcify.dev/signature-database/v1/lookup"
```

## Constructors

### memorySignatureCache

Since 0.0.1. Stability: unstable.

A cache in memory, for one process.

```ts
declare function memorySignatureCache(): SignatureCache
```

### signatureLookup

Since 0.0.1. Stability: unstable.

A lookup against a 4byte-style database (Sourcify's by default): cached selectors are answered from `cache`, the
rest in one GET. Errors share the function selector namespace, so they are looked up as functions.

```ts
declare function signatureLookup(
  options?: {
    readonly endpoint?: string | undefined
    readonly cache?: SignatureCache | undefined
    readonly fetch?: typeof globalThis.fetch | undefined
  }
): SignatureLookup
```

## Models

### SignatureCache

Since 0.0.1. Stability: unstable.

Where looked-up signatures are kept between lookups.

```ts
interface SignatureCache {
  readonly get: (selector: Hex) => Promise<ReadonlyArray<string> | undefined>
  readonly set: (selector: Hex, signatures: ReadonlyArray<string>) => Promise<void>
}
```

### SignatureLookup

Since 0.0.1. Stability: unstable.

Text signatures (`"InsufficientBalance()"`) for selectors; a selector with none maps to an empty list.

```ts
interface SignatureLookup {
  readonly lookup: (selectors: ReadonlyArray<Hex>) => Promise<ReadonlyMap<Hex, ReadonlyArray<string>>>
}
```
