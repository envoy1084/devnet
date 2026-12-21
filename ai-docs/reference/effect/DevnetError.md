# devnet/effect/DevnetError

Errors raised while managing a devnet.

Every failure of the devnet lifecycle (finding binaries, starting nodes,
waiting for readiness, using a stopped devnet) is reported as a single
`DevnetError`. The wrapper records where the failure happened (`module`,
`method` and, when relevant, `chain`) and carries a tagged `reason` that
describes what went wrong. Errors raised by viem calls are not wrapped.

The `reason` union is open: new reasons are added in minor releases, so
match the reasons you handle with `Effect.catchReason` and let the rest
propagate instead of matching exhaustively.

```ts
import { DevnetError } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Errors](#errors) · [Guards](#guards) · [Models](#models) · [Reasons](#reasons)

## Errors

### DevnetError

Since 0.0.1. Stability: unstable.

The single error type of the devnet lifecycle.

**When to use**

Use to handle devnet failures from the Effect API, matching the reasons you
care about with `Effect.catchReason`.

**Details**

The wrapper records where the failure happened and delegates its message to
the `reason`. When the reason carries a `cause`, it is copied onto the
wrapper so stack traces and `Error.cause` chains stay intact.

```ts
class DevnetError extends Data.TaggedError("DevnetError")<{
  readonly module: string
  readonly method: string
  readonly chain?: string | undefined
  readonly reason: Reason
  readonly cause?: unknown
}> {
  constructor(options: {
    readonly module: string
    readonly method: string
    readonly chain?: string | undefined
    readonly reason: Reason
  })

  readonly [TypeId]: typeof TypeId = TypeId

  override get message(): string
}
```

**Example** (Handling one reason)

```ts
import { DevnetError } from "devnet/effect"
import { Effect } from "effect"

const failure = new DevnetError.DevnetError({
  module: "Anvil",
  method: "start",
  reason: new DevnetError.BinaryNotFound({ binary: "anvil", searched: ["PATH"] })
})

const program = Effect.fail(failure).pipe(
  Effect.catchReason("DevnetError", "BinaryNotFound", (reason) => Effect.succeed(reason.binary))
)

Effect.runSync(program) // => "anvil"
failure.message // => "anvil not found (searched: PATH)"
```

**Example** (Handling several reasons with a default)

```ts
import { DevnetError } from "devnet/effect"
import { Effect } from "effect"

const failure = new DevnetError.DevnetError({
  module: "Ports",
  method: "check",
  reason: new DevnetError.PortUnavailable({ host: "127.0.0.1", port: 8545 })
})

const program = Effect.fail(failure).pipe(
  Effect.catchReasons("DevnetError", {
    PortUnavailable: (reason) => Effect.succeed(`busy ${reason.port}`),
    BinaryNotFound: () => Effect.succeed("install anvil")
  }, () => Effect.succeed("unexpected"))
)

Effect.runSync(program) // => "busy 8545"
```

**Members**

- `TypeId`: Marks this value as a devnet error for runtime guards.
- `message`: The reason's message, prefixed with the chain when one is recorded.

**See also**

- [`isDevnetError`](DevnetError.md#isdevneterror) for narrowing unknown values

## Guards

### isDevnetError

Since 0.0.1. Stability: unstable.

Returns `true` if a value is a `DevnetError`.

**When to use**

Use to narrow a caught value, such as a rejection from the Promise API, to
`DevnetError`.

```ts
declare function isDevnetError(u: unknown): u is DevnetError
```

**Example** (Narrowing a caught value)

```ts
import { DevnetError } from "devnet/effect"

const error = new DevnetError.DevnetError({
  module: "Devnet",
  method: "chain",
  reason: new DevnetError.Disposed({ devnet: "local" })
})

DevnetError.isDevnetError(error) // => true
DevnetError.isDevnetError(new Error("boom")) // => false
```

## Models

### Reason

Since 0.0.1. Stability: unstable.

Every reason a `DevnetError` can carry.

**Details**

The union is open: later releases add reasons without a major version bump.

```ts
type Reason =
  | BinaryNotFound
  | VersionUnsupported
  | BinaryDownloadFailed
  | StartupTimeout
  | ProcessCrashed
  | ReadinessFailed
  | PortUnavailable
  | InvalidConfig
  | FamilyUnavailable
  | ForkUnavailable
  | RpcFailed
  | TransportFailed
  | ContractReverted
  | TransactionRejected
  | ViemFailed
  | OperationTimeout
  | ModuleFailed
  | DeployFailed
  | AddressMismatch
  | CodeMismatch
  | ArtifactInvalid
  | StateInvalid
  | SnapshotNotFound
  | IsolationFailed
  | ClockDiverged
  | ClockBackwards
  | FundingFailed
  | UserOperationFailed
  | UserOperationReverted
  | BundlerFailed
  | RelayFailed
  | InvalidMessage
  | ContainerFailed
  | DockerUnavailable
  | PackageMissing
  | ResourceExhausted
  | Aborted
  | ExtensionFailed
  | CaptureMismatch
  | GatewayUnrecorded
  | PatchFailed
  | BundlerResyncFailed
  | Unsupported
  | Disposed
  | NotProvided
```

## Reasons

### Aborted

Since 0.0.1. Stability: unstable.

An operation was cancelled through an `AbortSignal`.

```ts
class Aborted extends Data.TaggedError("Aborted")<{
  readonly reason?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Uses the abort reason's message when it has one.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### AddressMismatch

Since 0.0.1. Stability: unstable.

A deterministic deployment landed at a different address than expected.

```ts
class AddressMismatch extends Data.TaggedError("AddressMismatch")<{
  readonly label: string
  readonly expected: string
  readonly actual: string
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the contract and both addresses.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### ArtifactInvalid

Since 0.0.1. Stability: unstable.

A compiled contract artifact could not be read or used.

```ts
class ArtifactInvalid extends Data.TaggedError("ArtifactInvalid")<{
  readonly path: string
  readonly contract?: string | undefined
  readonly description: string
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the artifact and the problem.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### BinaryDownloadFailed

Since 0.0.1. Stability: unstable.

A pinned binary could not be downloaded, its checksum did not match, or its archive could not be extracted.

```ts
class BinaryDownloadFailed extends Data.TaggedError("BinaryDownloadFailed")<{
  readonly binary: string
  readonly version: string
  readonly host: string
  readonly stage: "Download" | "Checksum" | "Extract"
  readonly expected?: string | undefined
  readonly actual?: string | undefined
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the binary, the host and the stage that failed.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### BinaryNotFound

Since 0.0.1. Stability: unstable.

A required binary could not be found in any of the searched locations.

```ts
class BinaryNotFound extends Data.TaggedError("BinaryNotFound")<{
  readonly binary: string
  readonly searched: ReadonlyArray<string>
  readonly hint?: string | undefined
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the binary, every location that was searched and, when known, how to install it.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### BundlerFailed

Since 0.0.1. Stability: unstable.

A bundler failed an operation devnet asked of it, such as restarting after a revert.

```ts
class BundlerFailed extends Data.TaggedError("BundlerFailed")<{
  readonly bundler: string
  readonly operation: string
  readonly description: string
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the bundler, the operation and the failure.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### BundlerResyncFailed

Since 0.0.1. Stability: unstable.

A bundler could not catch up with a chain that reverted: its reset or its restart failed.

```ts
class BundlerResyncFailed extends Data.TaggedError("BundlerResyncFailed")<{
  readonly kind: "alto" | "rundler"
  readonly mode: "reset" | "restart"
  readonly detail: string
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the bundler, the mode and what failed.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### CaptureMismatch

Since 0.0.1. Stability: unstable.

A captured state answers a sample call differently from the chain it was captured from: the samples did not cover
a slot the call reads, or the result depends on time.

```ts
class CaptureMismatch extends Data.TaggedError("CaptureMismatch")<{
  readonly sample: string
  readonly expected: { readonly status: "success" | "reverted"; readonly data: string }
  readonly actual: { readonly status: "success" | "reverted"; readonly data: string }
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the sample and both outcomes.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### ClockBackwards

Since 0.0.1. Stability: unstable.

A clock move would take a chain back in time: anvil's block timestamps only increase.

```ts
class ClockBackwards extends Data.TaggedError("ClockBackwards")<{
  readonly chain: string
  readonly latest: bigint
  readonly target: bigint
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the chain, its latest timestamp and the target.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### ClockDiverged

Since 0.0.1. Stability: unstable.

A chain's clock is not at the time devnet set it to.

```ts
class ClockDiverged extends Data.TaggedError("ClockDiverged")<{
  readonly chain: string
  readonly expected: bigint
  readonly actual: bigint
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the chain and both timestamps, in seconds.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### CodeMismatch

Since 0.0.1. Stability: unstable.

The code at a known address does not match the expected code hash.

```ts
class CodeMismatch extends Data.TaggedError("CodeMismatch")<{
  readonly label: string
  readonly address: string
  readonly expected: string
  readonly actual: string
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the contract, its address and both code hashes.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### ContainerFailed

Since 0.0.1. Stability: unstable.

A Docker container failed to pull, start, become ready, or keep running.

```ts
class ContainerFailed extends Data.TaggedError("ContainerFailed")<{
  readonly phase: keyof typeof containerPhases
  readonly image?: string | undefined
  readonly container?: string | undefined
  readonly exitCode?: number | undefined
  readonly status?: number | undefined
  readonly logs: ReadonlyArray<string>
  readonly detail?: string | undefined
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the image (or container), how it failed, in which phase, and the Engine's detail.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### ContractReverted

Since 0.0.1. Stability: unstable.

A contract call made by devnet, such as a deployment or a module's setup call, reverted.

```ts
class ContractReverted extends Data.TaggedError("ContractReverted")<{
  readonly address?: string | undefined
  readonly label?: string | undefined
  readonly functionName?: string | undefined
  readonly errorName?: string | undefined
  readonly args?: ReadonlyArray<unknown> | undefined
  readonly reason?: string | undefined
  readonly data?: string | undefined
  readonly trace?: string | undefined
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the call, the decoded revert and, when known, where it reverted.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### DeployFailed

Since 0.0.1. Stability: unstable.

A contract deployment requested by a module failed.

```ts
class DeployFailed extends Data.TaggedError("DeployFailed")<{
  readonly label: string
  readonly module?: string | undefined
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the contract label and the module that deployed it.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### Disposed

Since 0.0.1. Stability: unstable.

The devnet was used after it had been stopped.

```ts
class Disposed extends Data.TaggedError("Disposed")<{
  readonly devnet: string
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the devnet that was already stopped.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### DockerUnavailable

Since 0.0.1. Stability: unstable.

No Docker Engine could be reached on any known socket.

```ts
class DockerUnavailable extends Data.TaggedError("DockerUnavailable")<{
  readonly detail: "no-socket" | "ping-failed" | "api-too-old" | "unsupported-host" | "compose-missing"
  readonly socket?: string | undefined
  readonly tried: ReadonlyArray<string>
  readonly hint?: string | undefined
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Says why no Engine could be used, every socket tried, and what to do.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### ExtensionFailed

Since 0.0.1. Stability: unstable.

A third-party module failed with its own tagged failure.

```ts
class ExtensionFailed extends Data.TaggedError("ExtensionFailed")<{
  readonly module: string
  readonly tag: string
  readonly description: string
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the module, its failure tag and the description.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### FamilyUnavailable

Since 0.0.1. Stability: unstable.

The resolved anvil binary was built without the chain family a chain needs.

```ts
class FamilyUnavailable extends Data.TaggedError("FamilyUnavailable")<{
  readonly family: string
  readonly binary: string
  readonly version: string
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the family, the anvil version and its path.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### ForkUnavailable

Since 0.0.1. Stability: unstable.

The RPC endpoint a chain forks from could not be reached.

```ts
class ForkUnavailable extends Data.TaggedError("ForkUnavailable")<{
  readonly host: string
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the fork host, never its full URL.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### FundingFailed

Since 0.0.1. Stability: unstable.

An ERC-20 balance or allowance could not be set by any strategy.

```ts
class FundingFailed extends Data.TaggedError("FundingFailed")<{
  readonly token: string
  readonly holder: string
  readonly tried: ReadonlyArray<string>
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the token, the holder and the strategies tried.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### GatewayUnrecorded

Since 0.0.6. Stability: unstable.

A CCIP-Read lookup that a capture's replay has no recorded answer for: the lookup fails instead of reaching the
gateway, unless the capture sets `ccipRead: { network: true }`.

```ts
class GatewayUnrecorded extends Data.TaggedError("GatewayUnrecorded")<{
  readonly urls: ReadonlyArray<string>
  readonly sender: string
  readonly data: string
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the URLs, the sender and the calldata.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### InvalidConfig

Since 0.0.1. Stability: unstable.

A configuration value is invalid or conflicts with another one.

```ts
class InvalidConfig extends Data.TaggedError("InvalidConfig")<{
  readonly path: string
  readonly description: string
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the configuration path and the problem.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### InvalidMessage

Since 0.0.1. Stability: unstable.

A message failed the relayer's validation, such as an interop identifier naming a chain outside the dependency set.

```ts
class InvalidMessage extends Data.TaggedError("InvalidMessage")<{
  readonly route: string
  readonly messageId: string
  readonly check:
    | "unknown-source-chain"
    | "not-in-dependency-set"
    | "log-missing"
    | "timestamp-mismatch"
    | "payload-mismatch"
  readonly detail: string
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the route, the message and the check it failed.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### IsolationFailed

Since 0.0.1. Stability: unstable.

A participant of test isolation (a chain, bundler or relayer) failed to snapshot, revert, reset or restore.

```ts
class IsolationFailed extends Data.TaggedError("IsolationFailed")<{
  readonly participant: string
  readonly operation: "Snapshot" | "Revert" | "Reset" | "Restore" | "Quiesce" | "Verify"
  readonly detail?: string | undefined
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the participant, the operation and, when known, what went wrong.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### ModuleFailed

Since 0.0.1. Stability: unstable.

A module failed while setting up, loading, or exposing its helpers on a chain.

```ts
class ModuleFailed extends Data.TaggedError("ModuleFailed")<{
  readonly module: string
  readonly chain?: string | undefined
  readonly phase: "Setup" | "Load" | "AfterLoad" | "Expose" | "Start" | "Attach"
  readonly cause: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the module, the phase and the chain.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### NotProvided

Since 0.0.1. Stability: unstable.

A devnet service was used without the layer that provides it, such as `Devnet.chain(Local, "l1")` outside
`Devnet.layer(Local)` or `DevnetTest.layer(Local)`.

```ts
class NotProvided extends Data.TaggedError("NotProvided")<{
  readonly service: string
  readonly devnet: string
  readonly declaration: string
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the call, the devnet and the layer to provide.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### OperationTimeout

Since 0.0.1. Stability: unstable.

An operation that waits on a chain or a sidecar did not finish within its timeout.

```ts
class OperationTimeout extends Data.TaggedError("OperationTimeout")<{
  readonly operation: string
  readonly timeoutMillis: number
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the operation and the timeout.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### PackageMissing

Since 0.0.1. Stability: unstable.

An optional package a feature needs is not installed.

```ts
class PackageMissing extends Data.TaggedError("PackageMissing")<{
  readonly package: string
  readonly feature: string
  readonly range?: string | undefined
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the package, the feature that needs it and what to install.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### PatchFailed

Since 0.0.1. Stability: unstable.

An installed package does not match the files devnet patches: another version, or a modified file, so a patch
would not apply as pinned.

```ts
class PatchFailed extends Data.TaggedError("PatchFailed")<{
  readonly target: string
  readonly version: string
  readonly file: string
  readonly expected: string
  readonly actual: string
  readonly hint?: string | undefined
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the package, the file and both hashes.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### PortUnavailable

Since 0.0.1. Stability: unstable.

A fixed port could not be bound because another process holds it.

```ts
class PortUnavailable extends Data.TaggedError("PortUnavailable")<{
  readonly host: string
  readonly port: number
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the port and host.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### ProcessCrashed

Since 0.0.1. Stability: unstable.

A process exited unexpectedly, during startup or while running.

```ts
class ProcessCrashed extends Data.TaggedError("ProcessCrashed")<{
  readonly process: string
  readonly phase: "Startup" | "Running"
  readonly pid?: number | undefined
  readonly exitCode?: number | undefined
  readonly signal?: string | undefined
  readonly outputTail: ReadonlyArray<string>
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the process, how it exited and in which phase.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### ReadinessFailed

Since 0.0.1. Stability: unstable.

A readiness check decided that a started process can never become ready, such as a node reporting the wrong hardfork.

```ts
class ReadinessFailed extends Data.TaggedError("ReadinessFailed")<{
  readonly process: string
  readonly check: string
  readonly description: string
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the process and why it cannot become ready.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### RelayFailed

Since 0.0.1. Stability: unstable.

A cross-chain message could not be relayed: its route could not decode, validate or plan it, its delivery failed
or reverted (with the decoded revert), a wait timed out, or a flush did not settle.

```ts
class RelayFailed extends Data.TaggedError("RelayFailed")<{
  readonly route: string
  readonly messageId?: string | undefined
  readonly phase: keyof typeof relayPhases
  readonly detail: string
  readonly revert?: {
    readonly selector?: string | undefined
    readonly name?: string | undefined
    readonly args?: ReadonlyArray<unknown> | undefined
    readonly data?: string | undefined
  } | undefined
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the route, the message, the phase and what went wrong.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### ResourceExhausted

Since 0.0.1. Stability: unstable.

Starting another instance would exceed the configured resource budget.

```ts
class ResourceExhausted extends Data.TaggedError("ResourceExhausted")<{
  readonly resource: "Instances" | "Cost" | "Memory"
  readonly limit: number
  readonly requested: number
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the resource, the request and the limit.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### RpcFailed

Since 0.0.1. Stability: unstable.

A JSON-RPC request made by devnet itself returned an error.

```ts
class RpcFailed extends Data.TaggedError("RpcFailed")<{
  readonly method: string
  readonly code?: number | undefined
  readonly description: string
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the method, the JSON-RPC error code and its message.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### SnapshotNotFound

Since 0.0.1. Stability: unstable.

A snapshot id does not exist on the chain, usually because it was already reverted to.

```ts
class SnapshotNotFound extends Data.TaggedError("SnapshotNotFound")<{
  readonly chain: string
  readonly id: string
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the snapshot and the chain.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### StartupTimeout

Since 0.0.1. Stability: unstable.

A process or container did not become ready within its startup timeout.

```ts
class StartupTimeout extends Data.TaggedError("StartupTimeout")<{
  readonly process: string
  readonly timeoutMillis: number
  readonly check: string
  readonly lastOutput: ReadonlyArray<string>
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the process, the timeout and the readiness check that never passed.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### StateInvalid

Since 0.0.1. Stability: unstable.

A saved state file cannot be loaded into this devnet.

```ts
class StateInvalid extends Data.TaggedError("StateInvalid")<{
  readonly path: string
  readonly field: string
  readonly description: string
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the state file, the field and the problem.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### TransactionRejected

Since 0.0.1. Stability: unstable.

A node refused a transaction before running it: the sender cannot pay, or its nonce, gas or fee cap is wrong.

```ts
class TransactionRejected extends Data.TaggedError("TransactionRejected")<{
  readonly kind: "InsufficientFunds" | "NonceTooLow" | "NonceTooHigh" | "IntrinsicGasTooLow" | "FeeCapTooLow" | "Other"
  readonly description: string
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names why the transaction was rejected.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### TransportFailed

Since 0.0.1. Stability: unstable.

A request made by devnet itself could not reach a node or sidecar.

```ts
class TransportFailed extends Data.TaggedError("TransportFailed")<{
  readonly host: string
  readonly description: string
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the host and the transport failure.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### Unsupported

Since 0.0.1. Stability: unstable.

The requested capability is not available for this chain, engine or backend.

```ts
class Unsupported extends Data.TaggedError("Unsupported")<{
  readonly capability: string
  readonly backend?: string | undefined
  readonly engine?: string | undefined
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the capability and, when known, the engine or backend lacking it.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### UserOperationFailed

Since 0.0.1. Stability: unstable.

A user operation was rejected by the bundler or reverted on chain.

```ts
class UserOperationFailed extends Data.TaggedError("UserOperationFailed")<{
  readonly userOpHash?: string | undefined
  readonly entryPoint?: string | undefined
  readonly code?: number | undefined
  readonly reason?: string | undefined
  readonly data?: string | undefined
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the user operation, the bundler's error code and its reason.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### UserOperationReverted

Since 0.0.1. Stability: unstable.

A user operation was included, but its call reverted: the EntryPoint emitted `UserOperationEvent` with
`success: false`. `reason` is the revert data, `decoded` its error by name when an ABI devnet knows declares it.

```ts
class UserOperationReverted extends Data.TaggedError("UserOperationReverted")<{
  readonly userOpHash: string
  readonly transactionHash?: string | undefined
  readonly reason?: string | undefined
  readonly decoded?: string | undefined
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the user operation and its decoded error, or its revert data.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### VersionUnsupported

Since 0.0.1. Stability: unstable.

A binary was found but its version is outside the supported range.

```ts
class VersionUnsupported extends Data.TaggedError("VersionUnsupported")<{
  readonly binary: string
  readonly version: string
  readonly required: string
  readonly hint?: string | undefined
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the binary, the version found, the supported range and, when known, how to install it.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason

### ViemFailed

Since 0.0.1. Stability: unstable.

A viem call failed in a way no other reason describes, such as invalid parameters caught before any request.

```ts
class ViemFailed extends Data.TaggedError("ViemFailed")<{
  readonly errorName: string
  readonly description: string
  readonly cause?: unknown
}> {
  override get message(): string
}
```

**Members**

- `message`: Names the viem error and its short message.

**See also**

- [`DevnetError`](DevnetError.md#devneterror) for the wrapper that carries this reason
