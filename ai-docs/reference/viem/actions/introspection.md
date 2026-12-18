# devnet/viem/actions/introspection

Introspection: what the node is and what it holds.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions) · [Models](#models)

## Actions

### getBlobByHash

Since 0.0.1. Stability: unstable.

Returns the blob with a versioned hash, or `null` when the node has none.

```ts
declare function getBlobByHash(client: Client, parameters: { readonly hash: Hash }): Promise<Hex | null>
```

### getBlobsByTransactionHash

Since 0.0.1. Stability: unstable.

Returns the blobs of a transaction, or `null` when it has none.

```ts
declare function getBlobsByTransactionHash(
  client: Client,
  parameters: { readonly hash: Hash }
): Promise<ReadonlyArray<Hex> | null>
```

### metadata

Since 0.0.1. Stability: unstable.

Returns the node's identity: its version, instance id, head and snapshots.

```ts
declare function metadata(client: Client): Promise<AnvilMetadata>
```

### nodeInfo

Since 0.0.1. Stability: unstable.

Returns the node's configuration and head.

```ts
declare function nodeInfo(client: Client): Promise<AnvilNodeInfo>
```

## Models

### AnvilMetadata

Since 0.0.1. Stability: unstable.

The node's identity, from `anvil_metadata`.

```ts
interface AnvilMetadata {
  readonly clientVersion: string
  readonly clientSemver: string
  readonly clientCommitSha: string
  readonly chainId: number
  readonly instanceId: Hash
  readonly latestBlockNumber: bigint
  readonly latestBlockHash: Hash
  readonly forkedNetwork: {
    readonly chainId: number
    readonly forkBlockNumber: bigint
    readonly forkBlockHash: Hash
  } | null
  readonly snapshots: Readonly<Record<string, readonly [bigint, Hash]>>
}
```

**Members**

- `clientVersion`: Such as `"anvil/v1.10.1"`.
- `instanceId`: Changes on every restart and every `anvil_reset`, so it tells two runs of one port apart.
- `snapshots`: The snapshots taken, by id: the block number and hash each reverts to.

### AnvilNodeInfo

Since 0.0.1. Stability: unstable.

The node's configuration and head, from `anvil_nodeInfo`.

```ts
interface AnvilNodeInfo {
  readonly currentBlockNumber: bigint
  readonly currentBlockTimestamp: bigint
  readonly currentBlockHash: Hash
  readonly hardFork: string
  readonly transactionOrder: string
  readonly environment: {
    readonly baseFee: bigint
    readonly chainId: number
    readonly gasLimit: bigint
    readonly gasPrice: bigint
  }
  readonly forkConfig: {
    readonly forkUrl: string | null
    readonly forkBlockNumber: bigint | null
    readonly forkRetryBackoff: number | null
  }
  readonly network: string
}
```

**Members**

- `hardFork`: The active hardfork, as anvil names it (`"Bpo1"`, `"T13"`, …).
- `network`: `"ethereum"`, `"optimism"`, `"tempo"`, …
