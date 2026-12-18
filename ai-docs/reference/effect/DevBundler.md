# devnet/effect/DevBundler

The dev bundler: an ERC-4337 bundler for tests, in the same process as the devnet.

It keeps no copy of the chain (receipts, nonces and lookups are read from the node on every request), has no clock
of its own (time checks use the chain's pending block), never polls and never retries. Its only state, the
mempool, is an isolation participant, so a revert restores it with the chains. It serves EntryPoints v0.6–v0.9,
estimates gas, validates with the EntryPoint (`entrypoint`), with ERC-7562's rules too (`full`) or not at all
(`off`), and bundles each operation at once (`immediate`, the default), as they arrive (`auto`) or on `flush`
(`manual`).

```ts
import { DevBundler } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Layers](#layers) · [Models](#models) · [Services](#services) · [Validation](#validation-1)

## Constructors

### make

Since 0.0.1. Stability: unstable.

Starts a dev bundler on a chain.

**Details**

Executors (keys derived per EntryPoint version) are funded without transactions when it starts and topped up before
each bundle. Bundles are sent synchronously, so an `eth_sendUserOperation` in `immediate` mode returns once its
receipt exists. The bundler stops with the scope.

```ts
declare function make(options: Options): Effect.Effect<Service, DevnetError.DevnetError, Scope.Scope>
```

**Example** (A dev bundler for a devnet chain)

```ts
import { DevBundler, Devnet } from "devnet/effect"
import { Effect } from "effect"
import { createBundlerClient } from "viem/account-abstraction"

const program = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  const bundler = yield* DevBundler.make({ rpc: l1 })
  const client = createBundlerClient({ client: l1.client, transport: bundler.transport })
})
```

### specTestProfile

Since 0.0.1. Stability: unstable.

The settings eth-infinitism's bundler-spec-tests expect: full validation, bundles only on
`debug_bundler_sendBundleNow`, and staking as the suite stakes (1 ether, an unstake delay of 2 seconds).

```ts
declare const specTestProfile: Pick<Options, "validation" | "bundling" | "compliance">
```

**Example** (The dev bundler under the spec tests)

```ts
import { DevBundler } from "devnet/effect"
import { Effect } from "effect"

const program = Effect.gen(function*() {
  const bundler = yield* DevBundler.make({ rpc: l1, ...DevBundler.specTestProfile })
})
```

## Layers

### layer

Since 0.0.1. Stability: unstable.

A layer of the dev bundler service.

```ts
declare function layer(options: Options): Layer.Layer<DevBundler, DevnetError.DevnetError>
```

### routes

Since 0.0.1. Stability: unstable.

The bundler's JSON-RPC routes for an `HttpRouter`: `POST <path>` and `GET <path>/health`, to serve it next to other
routes on one server.

```ts
declare function routes(
  bundler: Service,
  options?: { readonly path?: string | undefined }
): Layer.Layer<never, never, HttpRouter.HttpRouter>
```

## Models

### Bundling

Since 0.0.1. Stability: unstable.

When the bundler bundles: each operation at once (`immediate`), as they arrive (`auto`), or on `flush` (`manual`).

```ts
type Bundling = "immediate" | "auto" | "manual"
```

### EntryPointVersion

Since 0.0.1. Stability: unstable.

An EntryPoint version.

```ts
type EntryPointVersion = "0.6" | "0.7" | "0.8" | "0.9"
```

### Options

Since 0.0.1. Stability: unstable.

The options of a dev bundler.

```ts
interface Options {
  readonly rpc: Chain.Handle<string, any> | { readonly url: string }
  readonly entryPoints?: ReadonlyArray<EntryPointVersion> | "detect" | undefined
  readonly bundling?: Bundling | undefined
  readonly validation?: Validation | undefined
  readonly compliance?: {
    readonly collector?: "js" | "struct" | undefined
    readonly minStake?: bigint | undefined
    readonly minUnstakeDelay?: number | undefined
    readonly precompiles?: "chain" | ReadonlyArray<Address> | undefined
    readonly reputation?: boolean | undefined
    readonly limits?: Partial<ReputationLimits> | undefined
  } | undefined
  readonly executors?: number | undefined
  readonly maxBundleSize?: number | undefined
  readonly mempool?: {
    readonly maxPerSender?: number | undefined
    readonly replacementBumpPercent?: number | undefined
  } | undefined
  readonly gas?: {
    readonly margin?: number | undefined
    readonly maxIterations?: number | undefined
  } | undefined
  readonly fees?: { readonly priorityFee?: bigint | undefined } | undefined
  readonly http?: false | { readonly port?: number | undefined; readonly host?: string | undefined } | undefined
}
```

**Members**

- `rpc`: The chain: a devnet chain's handle, or any anvil's URL.
- `entryPoints`: The EntryPoints to serve; `"detect"` (the default) serves every version with code on the chain.
- `compliance`: How `full` validation runs; ignored by the other modes, except by `validate`, which always runs it.
- `compliance.collector`: The tracer: anvil's JS engine (`js`, the default) or the struct logger (`struct`, slower and larger).
- `compliance.minStake`: The least stake, in wei, that counts as staked (1 ether by default).
- `compliance.minUnstakeDelay`: The least unstake delay, in seconds, that counts as staked (86,400 by default).
- `compliance.precompiles`: The precompiles validation may call: `"chain"` (the default) takes those the chain's `eth_config` lists among
  0x01–0x11 and P256VERIFY (0x100).
- `compliance.reputation`: Whether `full` mode tracks ERC-7562 reputation (`true` by default); without it, every entity stays `ok`.
- `compliance.limits`: ERC-7562's reputation and mempool constants, each defaulting to the ERC's value.
- `executors`: Executors per EntryPoint version (1 by default): bundles of one version are sent by one executor at a time.
- `maxBundleSize`: At most this many ops per bundle in `auto` and `manual` modes (16 by default).
- `fees`: The priority fee `pimlico_getUserOperationGasPrice` suggests (1,000,000 wei by default).
- `http`: The HTTP server: `127.0.0.1` on a free port by default (its address is `url`); `false` serves no HTTP, only the
  in-process `transport`.

### ReputationEntry

Since 0.0.1. Stability: unstable.

An entity's ERC-7562 reputation with one EntryPoint, decayed to the chain's current time.

```ts
interface ReputationEntry {
  readonly address: Address
  readonly opsSeen: number
  readonly opsIncluded: number
  readonly status: "ok" | "throttled" | "banned"
}
```

### ReputationLimits

Since 0.0.1. Stability: unstable.

ERC-7562's reputation and mempool constants (`SAME_SENDER_MEMPOOL_COUNT` is `sameSenderMempoolCount`, and so on).

```ts
interface ReputationLimits {
  readonly sameSenderMempoolCount: number
  readonly sameUnstakedEntityMempoolCount: number
  readonly throttledEntityMempoolCount: number
  readonly throttledEntityLiveBlocks: number
  readonly throttledEntityBundleCount: number
  readonly minInclusionRateDenominator: number
  readonly throttlingSlack: number
  readonly banSlack: number
  readonly banOpsSeenPenalty: number
  readonly maxOpsAllowedUnstakedEntity: number
}
```

### RuleId

Since 0.0.1. Stability: unstable.

An ERC-7562 rule the dev bundler reports a violation of.

```ts
type RuleId =
  | "OP-011"
  | "OP-012"
  | "OP-013"
  | "OP-020"
  | "OP-031"
  | "OP-041"
  | "OP-054"
  | "OP-061"
  | "OP-062"
  | "OP-080"
  | "STO-022"
  | "STO-031"
  | "STO-032"
  | "STO-033"
  | "EREP-040"
  | "EREP-050"
  | "AUTH-030"
```

### Service

Since 0.0.1. Stability: unstable.

A running dev bundler.

```ts
interface Service {
  readonly url: string | undefined
  readonly chainId: number
  readonly entryPoints: ReadonlyArray<{ readonly version: EntryPointVersion; readonly address: Address }>
  readonly request: (
    request: { readonly method: string; readonly params?: ReadonlyArray<unknown> | undefined }
  ) => Effect.Effect<unknown, DevnetError.DevnetError>
  readonly answer: (body: unknown) => Effect.Effect<unknown>
  readonly transport: Transport
  readonly flush: Effect.Effect<ReadonlyArray<Hash>, DevnetError.DevnetError>
  readonly setBundling: (mode: Bundling) => Effect.Effect<void>
  readonly dumpMempool: (
    entryPoint?: Address | undefined
  ) => Effect.Effect<ReadonlyArray<RpcUserOperation>, DevnetError.DevnetError>
  readonly validate: (
    userOperation: UserOperation,
    options: { readonly entryPoint: Address }
  ) => Effect.Effect<ValidationReport, DevnetError.DevnetError>
  readonly reputation: {
    readonly dump: (entryPoint: Address) => Effect.Effect<ReadonlyArray<ReputationEntry>, DevnetError.DevnetError>
    readonly set: (
      entries: ReadonlyArray<Pick<ReputationEntry, "address" | "opsSeen" | "opsIncluded">>,
      entryPoint: Address
    ) => Effect.Effect<void, DevnetError.DevnetError>
    readonly clear: Effect.Effect<void>
  }
  readonly clear: Effect.Effect<void>
  readonly participant: Isolation.Participant
}
```

**Members**

- `url`: The HTTP JSON-RPC endpoint (`POST /`, and `GET /health`); `undefined` with `http: false`.
- `request`: A JSON-RPC request, in process; bundler errors are `UserOperationFailed` with the ERC-7769 code.
- `answer`: A JSON-RPC body (one request or a batch) answered as JSON-RPC: what an HTTP server serves.
- `transport`: A viem transport over `request`: no HTTP hop, no retries.
- `flush`: Bundles every eligible queued op now; the bundle transaction hashes (none when nothing was eligible).
- `dumpMempool`: The queued ops in arrival order, in RPC form, for one EntryPoint or all.
- `validate`: Runs full validation on `userOperation` without admitting it; an EntryPoint refusal fails, rules do not.
- `reputation`: ERC-7562 reputation, per EntryPoint: tracked in `full` mode, restored with the chains on a revert.
- `reputation.set`: Replaces the counters of the entities listed; their status follows from them.
- `clear`: Empties the mempool and forgets every op's status; reputation stays.
- `participant`: Snapshots and restores the mempool with the chains; register it with the devnet's isolation registry.

### Validation

Since 0.0.1. Stability: unstable.

How much the bundler validates: with the EntryPoint (`entrypoint`), not at all (`off`), or with the EntryPoint and
ERC-7562's rules on a traced validation (`full`).

```ts
type Validation = "entrypoint" | "off" | "full"
```

### ValidationReport

Since 0.0.1. Stability: unstable.

What full validation found for a user operation, without admitting it: the violations, each entity's stake, the
validity window, and the trace's size.

```ts
interface ValidationReport {
  readonly ok: boolean
  readonly violations: ReadonlyArray<Violation>
  readonly entities: ReadonlyArray<{
    readonly role: ViolationEntity
    readonly address: Address
    readonly staked: boolean
    readonly stake: bigint
    readonly unstakeDelaySec: bigint
  }>
  readonly validAfter: bigint
  readonly validUntil: bigint
  readonly trace: { readonly collector: "js" | "struct"; readonly steps: number; readonly bytes: number }
}
```

### Violation

Since 0.0.1. Stability: unstable.

A broken ERC-7562 rule: the ERC-7769 code the bundler answers with (`-32502`, or `-32505` when staking the entity
would allow it) and its message, naming the rule.

```ts
interface Violation {
  readonly rule: RuleId
  readonly entity: ViolationEntity
  readonly code: number
  readonly message: string
  readonly detail: {
    readonly opcode?: string | undefined
    readonly address?: Address | undefined
    readonly slot?: Hex | undefined
    readonly access?: "read" | "write" | undefined
  }
}
```

### ViolationEntity

Since 0.0.1. Stability: unstable.

The entity whose validation broke a rule.

```ts
type ViolationEntity = "account" | "factory" | "paymaster" | "aggregator"
```

## Services

### DevBundler

Since 0.0.1. Stability: unstable.

The dev bundler service.

```ts
class DevBundler extends Context.Service<DevBundler, Service>()("devnet/effect/DevBundler") {}
```

## Validation

### validate

Since 0.0.1. Stability: unstable.

Runs full validation (the EntryPoint, then ERC-7562's rules on the traced validation) on a user operation without
admitting it, whatever the bundler's `validation` mode.

**Details**

The EntryPoint refusing the operation (an `AAxx` reason) fails with `UserOperationFailed`; broken rules do not
fail: they are the report's `violations`, in the order validation ran, each with the code and message
`eth_sendUserOperation` answers with in `full` mode.

```ts
declare function validate(
  userOperation: UserOperation,
  options: { readonly entryPoint: Address }
): (bundler: Service) => Effect.Effect<ValidationReport, DevnetError.DevnetError>
declare function validate(
  bundler: Service,
  userOperation: UserOperation,
  options: { readonly entryPoint: Address }
): Effect.Effect<ValidationReport, DevnetError.DevnetError>
```

**Example** (Checking an account's validation)

```ts
import { DevBundler } from "devnet/effect"
import { Effect } from "effect"
import { entryPoint07Address } from "viem/account-abstraction"

const program = Effect.gen(function*() {
  const bundler = yield* DevBundler.make({ rpc: l1 })
  const report = yield* DevBundler.validate(bundler, userOperation, { entryPoint: entryPoint07Address })
  for (const violation of report.violations) console.log(violation.rule, violation.message)
})
```
