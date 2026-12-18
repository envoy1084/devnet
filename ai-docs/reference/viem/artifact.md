# devnet/viem/artifact

Compiled contracts as Foundry and Hardhat write them: one parser for both formats, ABI pinning, and library
linking. Pure functions, no file access; `devnet/artifacts` and `Artifact` in `devnet/effect` read the files.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Models](#models) · [Utils](#utils)

## Constructors

### parseArtifact

Since 0.0.1. Stability: unstable.

Parses a Foundry (`bytecode.object`) or Hardhat (`_format`, `bytecode` string) artifact. With `abi`, the file's ABI
must have the same functions, events, errors and constructor (in any order), and the artifact is typed with it.

```ts
declare function parseArtifact<const abi extends Abi = Abi>(
  json: unknown,
  options?: { readonly abi?: abi | undefined; readonly path?: string | undefined }
): Artifact<abi>
```

## Models

### Artifact

Since 0.0.1. Stability: unstable.

A compiled contract: its ABI, creation code (which may hold library placeholders) and, when the artifact has them,
runtime code, link and immutable references and names.

```ts
interface Artifact<abi extends Abi = Abi> {
  readonly abi: abi
  readonly bytecode: Hex
  readonly deployedBytecode?: Hex | undefined
  readonly linkReferences?: LinkReferences | undefined
  readonly deployedLinkReferences?: LinkReferences | undefined
  readonly immutableReferences?: ImmutableReferences | undefined
  readonly contractName?: string | undefined
  readonly sourceName?: string | undefined
}
```

### ImmutableReferences

Since 0.0.1. Stability: unstable.

Byte ranges of immutables in runtime code, by AST id.

```ts
type ImmutableReferences = Readonly<
  Record<string, ReadonlyArray<{ readonly start: number; readonly length: number }>>
>
```

### Libraries

Since 0.0.1. Stability: unstable.

Library addresses by `"File.sol:Library"`, or by bare `"Library"` when only one library has that name.

```ts
type Libraries = Readonly<Record<string, Address>>
```

### LinkReferences

Since 0.0.1. Stability: unstable.

Byte ranges of library placeholders in bytecode, by source file and library name.

```ts
type LinkReferences = Readonly<
  Record<string, Readonly<Record<string, ReadonlyArray<{ readonly start: number; readonly length: number }>>>>
>
```

## Utils

### isLinked

Since 0.0.1. Stability: unstable.

Whether bytecode has no library placeholders left.

```ts
declare function isLinked(bytecode: Hex): boolean
```

**Example** (A placeholder is 40 characters between `__$` and `$__`)

```ts
import { isLinked } from "devnet/viem"

isLinked("0x6080") // => true
isLinked(`0x73__$${"ab".repeat(17)}$__63`) // => false
```

### linkBytecode

Since 0.0.1. Stability: unstable.

Writes library addresses over their placeholders. A library is named `"File.sol:Library"` (the file may be given
by its end, such as `"Linked.sol"` for `"project/contracts/Linked.sol"`) or by its bare name when only one library
has it; a placeholder left unfilled throws `UnlinkedBytecodeError` naming every missing library.

```ts
declare function linkBytecode(bytecode: Hex, references: LinkReferences | undefined, libraries?: Libraries): Hex
```

**Example** (Linking one library)

```ts
import { linkBytecode } from "devnet/viem"

const bytecode = `0x73__$${"ab".repeat(17)}$__63` as const
const linked = linkBytecode(bytecode, { "Linked.sol": { MathLib: [{ start: 1, length: 20 }] } }, {
  MathLib: "0x00000000000000000000000000000000000000aa"
})
linked // => "0x7300000000000000000000000000000000000000aa63"
```
