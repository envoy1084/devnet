# devnet/viem/decode

Decoding reverts and logs offline, with the names and ABIs the chain's registry knows: deploys, module contracts,
labels. A public signature database is asked only when a lookup is passed.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Actions](#actions) · [Constants](#constants) · [Models](#models) · [Utils](#utils)

## Actions

### decodeLogs

Since 0.0.1. Stability: unstable.

Decodes logs with the registry (each log's address's ABI, then every registered ABI) and the ABIs passed; a log
nothing decodes keeps its raw fields.

```ts
declare function decodeLogs(
  client: Client | undefined,
  logs: ReadonlyArray<Log>,
  parameters?: { readonly abis?: ReadonlyArray<Abi> | undefined }
): ReadonlyArray<DecodedLog>
```

### decodeRevert

Since 0.0.1. Stability: unstable.

Decodes the revert in an error's cause chain, or revert data itself: `decodeRevertData`'s order, then, with
`lookup`, the signatures a database has for the selector. `undefined` when there is no revert data anywhere.

```ts
declare function decodeRevert(
  errorOrData: unknown,
  parameters?: DecodeParameters & { readonly lookup?: SignatureLookup | undefined }
): Promise<DecodedRevert | undefined>
```

## Constants

### wellKnownErrorsAbi

Since 0.0.1. Stability: unstable.

Errors of widely used contracts, tried after the registry and the ABIs passed: OpenZeppelin v5's ERC-20, ERC-721,
ERC-1155, Ownable, AccessControl, SafeERC20, Address, ReentrancyGuard and Pausable errors, Solady's common errors,
and the ERC-4337 EntryPoint's.

```ts
declare const wellKnownErrorsAbi: Abi
```

## Models

### DecodedLog

Since 0.0.1. Stability: unstable.

A log decoded with the ABI registered at its address (then the ABIs passed), with that address's label.

```ts
type DecodedLog = Log & {
  readonly eventName?: string | undefined
  readonly args?: unknown
  readonly label?: string | undefined
}
```

### DecodedRevert

Since 0.0.1. Stability: unstable.

A decoded revert: a custom error (and where its ABI came from), `Error(string)`'s reason, a panic, data nothing
decodes, or no data at all.

```ts
type DecodedRevert =
  | {
    readonly kind: "custom"
    readonly errorName: string
    readonly args: ReadonlyArray<unknown>
    readonly selector: Hex
    readonly signature: string
    readonly contract?: string | undefined
    readonly source: "registry" | "abis" | "well-known" | "lookup"
  }
  | { readonly kind: "reason"; readonly reason: string }
  | { readonly kind: "panic"; readonly code: bigint; readonly description: string }
  | { readonly kind: "unknown"; readonly data: Hex }
  | { readonly kind: "empty" }
```

**Members**

- `contract`: The label of the contract whose ABI declares the error, when the registry has it.

## Utils

### decodeRevertData

Since 0.0.1. Stability: unstable.

Decodes revert data without the network: `Error(string)`, `Panic(uint256)`, then custom errors from the registry
(the reverting address's ABI first, then every registered error), the ABIs passed, and `wellKnownErrorsAbi`.

```ts
declare function decodeRevertData(data: Hex, parameters?: DecodeParameters): DecodedRevert
```

**Example** (A require reason and a panic)

```ts
import { decodeRevertData } from "devnet/viem"

const reason = decodeRevertData(
  "0x08c379a00000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000000c4572726f72733a206e6f70650000000000000000000000000000000000000000"
)
reason // => { kind: "reason", reason: "Errors: nope" }
const panic = decodeRevertData("0x4e487b710000000000000000000000000000000000000000000000000000000000000012")
panic // => { kind: "panic", code: 18n, description: "division or modulo by zero" }
```

### getRevertData

Since 0.0.1. Stability: unstable.

The revert data in an error's cause chain: the first hex `data` on an RPC error (also `data.data`), a viem
`ContractFunctionRevertedError`'s `raw`, a decoded `frame`'s data, a trace attached by `traceOnFailure`, or a
`DevnetError`'s reason. A hex string is its own data.

```ts
declare function getRevertData(error: unknown): Hex | undefined
```
