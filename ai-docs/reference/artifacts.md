# devnet/artifacts

Loading Foundry and Hardhat artifacts from disk, behind Promises (Node). The parser is `parseArtifact` from
`devnet/viem`; `Artifact` in `devnet/effect` loads the same files as effects.

**Example** (A Foundry artifact with its ABI pinned)

```ts
import { loadFoundryArtifact } from "devnet/artifacts"
import { counterAbi } from "./abis"

const counter = await loadFoundryArtifact({ out: "out", contract: "Counter.sol:Counter" }, { abi: counterAbi })
```

```ts
import { … } from "devnet/artifacts"
```

Since 0.0.1. Stability: unstable.

[API reference](README.md) · [Guides](../README.md) · [Constructors](#constructors) · [Models](#models)

## Constructors

### fileSignatureCache

Since 0.0.1. Stability: unstable.

A signature cache in a JSON file shared by every process: `$XDG_CACHE_HOME/devnet/signatures.json` (or
`~/.cache/devnet/signatures.json`) by default. Each write re-reads the file, merges, and replaces it atomically (a
temporary file renamed over it): readers never see a partial file, and entries other processes wrote survive. Two
writes at the same instant can drop one entry, which only costs a later lookup.

```ts
declare function fileSignatureCache(options?: { readonly path?: string | undefined }): SignatureCache
```

### loadFoundryArtifact

Since 0.0.1. Stability: unstable.

Loads a Foundry artifact. With `abi`, the file's ABI must match it (in any order) and the artifact is typed with
it; otherwise `ArtifactInvalidError` lists what was added and removed.

```ts
declare function loadFoundryArtifact<const abi extends Abi = Abi>(
  ref: FoundryRef,
  options?: { readonly abi?: abi | undefined }
): Promise<Artifact<abi>>
```

### loadHardhatArtifact

Since 0.0.1. Stability: unstable.

Loads a Hardhat artifact (`hh3-artifact-1` or `hh-sol-artifact-1`), from `<artifacts>/contracts/<File>.sol/` or
`<artifacts>/<File>.sol/`.

```ts
declare function loadHardhatArtifact<const abi extends Abi = Abi>(
  ref: HardhatRef,
  options?: { readonly abi?: abi | undefined }
): Promise<Artifact<abi>>
```

## Models

### FoundryRef

Since 0.0.1. Stability: unstable.

A Foundry artifact: the path of its JSON file, or its `out` directory and `"File.sol:Contract"`, with the
compiler version when forge wrote one file per version (`Contract.0.8.30.json`).

```ts
type FoundryRef =
  | string
  | {
    readonly out: string
    readonly contract: `${string}.sol:${string}`
    readonly solc?: string | undefined
  }
```

### HardhatRef

Since 0.0.1. Stability: unstable.

A Hardhat artifact: the path of its JSON file, or its `artifacts` directory and `"File.sol:Contract"` (or
`"contracts/path/File.sol:Contract"`).

```ts
type HardhatRef = string | { readonly artifacts: string; readonly contract: `${string}.sol:${string}` }
```
