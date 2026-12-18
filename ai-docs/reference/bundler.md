# devnet/bundler

A dev bundler behind Promises: an ERC-4337 bundler for any anvil, such as a chain of a running devnet.

**Example** (A bundler for a devnet chain)

```ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { createDevBundler } from "devnet/bundler"
import { createBundlerClient } from "viem/account-abstraction"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
await using bundler = await createDevBundler({ rpc: devnet.l1 })
const client = createBundlerClient({ client: devnet.l1.client, transport: bundler.transport })
```

```ts
import { … } from "devnet/bundler"
```

Since 0.0.1. Stability: unstable.

[API reference](README.md) · [Guides](../README.md) · [Constructors](#constructors) · [Models](#models)

## Constructors

### createDevBundler

Since 0.0.1. Stability: unstable.

Starts a dev bundler on a chain and returns its handle once its EntryPoints are detected and its executors funded.

**Details**

It serves JSON-RPC over HTTP on `127.0.0.1` and a free port (`url`) unless `http` is `false`, and in process through
`transport`. A startup failure rejects with a `DevnetError`. The Effect counterpart is `DevBundler.make` in
`devnet/effect`, which can also join a devnet's snapshots and reverts.

```ts
declare function createDevBundler(options: CreateDevBundlerOptions): Promise<DevBundlerHandle>
```

## Models

### CreateDevBundlerOptions

Since 0.0.1. Stability: unstable.

The options of `createDevBundler`: those of `DevBundler.make` in `devnet/effect`, with the chain as a URL or a
devnet chain (anything with an `rpcUrl`).

```ts
interface CreateDevBundlerOptions extends Omit<DevBundler.Options, "rpc"> {
  readonly rpc: string | { readonly rpcUrl: string }
  readonly signal?: AbortSignal | undefined
}
```

**Members**

- `signal`: Cancels startup only: it rejects with `signal.reason` and stops what had started.

### DevBundlerHandle

Since 0.0.1. Stability: unstable.

A running dev bundler. `stop()` (or leaving an `await using` block) stops its HTTP server and bundling.

```ts
interface DevBundlerHandle extends AsyncDisposable {
  readonly url: string | undefined
  readonly chainId: number
  readonly entryPoints: DevBundler.Service["entryPoints"]
  readonly transport: Transport
  readonly request: (
    request: { readonly method: string; readonly params?: ReadonlyArray<unknown> | undefined },
    options?: CallOptions
  ) => Promise<unknown>
  readonly flush: (options?: CallOptions) => Promise<ReadonlyArray<Hash>>
  readonly setBundling: (mode: DevBundler.Bundling, options?: CallOptions) => Promise<void>
  readonly dumpMempool: (entryPoint?: Address, options?: CallOptions) => Promise<ReadonlyArray<RpcUserOperation>>
  readonly validate: (
    userOperation: UserOperation,
    options: { readonly entryPoint: Address } & CallOptions
  ) => Promise<DevBundler.ValidationReport>
  readonly reputation: {
    readonly dump: (entryPoint: Address, options?: CallOptions) => Promise<ReadonlyArray<DevBundler.ReputationEntry>>
    readonly set: (
      entries: ReadonlyArray<Pick<DevBundler.ReputationEntry, "address" | "opsSeen" | "opsIncluded">>,
      entryPoint: Address,
      options?: CallOptions
    ) => Promise<void>
    readonly clear: (options?: CallOptions) => Promise<void>
  }
  readonly clear: (options?: CallOptions) => Promise<void>
  readonly stop: () => Promise<void>
}
```

**Members**

- `url`: The HTTP JSON-RPC endpoint; `undefined` with `http: false`.
- `transport`: A viem transport that answers in process, without HTTP.
- `request`: A JSON-RPC request; bundler errors reject with `UserOperationFailed` and the ERC-7769 code.
- `flush`: Bundles every eligible queued op now; the bundle transaction hashes.
- `dumpMempool`: The queued ops in arrival order, for one EntryPoint or all.
- `validate`: Full ERC-7562 validation of an operation without admitting it; an EntryPoint refusal rejects, broken rules are
  the report's `violations` (see `DevBundler.validate`).
- `reputation`: ERC-7562 reputation, per EntryPoint (tracked in `full` mode).
- `clear`: Empties the mempool and forgets every op's status; reputation stays.
