# devnet/effect/Artifact

Loading Foundry and Hardhat artifacts as effects: the loaders of `devnet/artifacts`, failing with a `DevnetError`
whose reason is `ArtifactInvalid`.

```ts
import { Artifact } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors)

## Constructors

### loadFoundry

Since 0.0.1. Stability: unstable.

Loads a Foundry artifact, typed with `abi` when given (and checked against it).

```ts
declare function loadFoundry<const abi extends Abi = Abi>(
  ref: FoundryRef,
  options?: { readonly abi?: abi | undefined }
): Effect.Effect<Artifact<abi>, DevnetError.DevnetError>
```

### loadHardhat

Since 0.0.1. Stability: unstable.

Loads a Hardhat artifact, typed with `abi` when given (and checked against it).

```ts
declare function loadHardhat<const abi extends Abi = Abi>(
  ref: HardhatRef,
  options?: { readonly abi?: abi | undefined }
): Effect.Effect<Artifact<abi>, DevnetError.DevnetError>
```
