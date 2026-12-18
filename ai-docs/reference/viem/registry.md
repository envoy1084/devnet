# devnet/viem/registry

Which contract lives at an address: its ABI and a label, for decoding reverts and traces.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Getters](#getters) · [Models](#models)

## Constructors

### createAbiRegistry

Since 0.0.1. Stability: unstable.

Creates an empty registry.

```ts
declare function createAbiRegistry(): AbiRegistry
```

## Getters

### getAbiRegistry

Since 0.0.1. Stability: unstable.

Returns the registry of a client: its devnet transport's registry, or one kept per transport for other clients.

```ts
declare function getAbiRegistry(client: Client): AbiRegistry
```

## Models

### AbiEntry

Since 0.0.1. Stability: unstable.

A known contract.

```ts
interface AbiEntry {
  readonly address: Address
  readonly abi: Abi | undefined
  readonly label: string | undefined
}
```

### AbiError

Since 0.0.1. Stability: unstable.

An error fragment of an ABI.

```ts
type AbiError = Extract<Abi[number], { readonly type: "error" }>
```

### AbiRegistry

Since 0.0.1. Stability: unstable.

Contracts known by address, case-insensitively.

```ts
interface AbiRegistry {
  readonly register: (
    entry: { readonly address: Address; readonly abi: Abi; readonly label?: string | undefined }
  ) => void
  readonly label: (entry: { readonly address: Address; readonly label: string }) => void
  readonly lookup: (address: Address) => AbiEntry | undefined
  readonly errors: () => ReadonlyArray<AbiError>
  readonly entries: () => ReadonlyArray<AbiEntry>
}
```

**Members**

- `errors`: Every error fragment of every registered ABI, once per selector.
