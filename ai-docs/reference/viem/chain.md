# devnet/viem/chain

viem chain objects for devnet chains.

A devnet chain keeps its family's viem template (formatters, serializers, fees, so OP and Tempo transactions
decode) but has its own id and local RPC URLs. `localChain` makes one for a fresh chain, keeping only contracts
at fixed addresses (the OP predeploys); `mirrorChain` makes one for a fork, keeping the real chain's contracts
that exist at the fork block.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Models](#models)

## Constructors

### localChain

Since 0.0.1. Stability: unstable.

Returns a template re-keyed for a fresh local chain: its id, name and local URLs, `testnet: true`, and only the
contracts that exist on any chain of the family (the OP predeploys) plus `contracts`.

```ts
declare function localChain<const chain extends Chain, const id extends number>(
  template: chain,
  parameters: {
    readonly id: id
    readonly rpcUrl: string
    readonly wsUrl?: string | undefined
    readonly name?: string | undefined
    readonly sourceId?: number | undefined
    readonly contracts?: Contracts | undefined
  }
): LocalChain<chain, id>
```

**Example** (An OP Stack chain on a local node)

```ts
import { localChain } from "devnet/viem"
import { optimism } from "viem/chains"

const chain = localChain(optimism, { id: 901, rpcUrl: "http://127.0.0.1:8545" })
chain.id // => 901
chain.contracts?.l1Block?.address // => "0x4200000000000000000000000000000000000015"
chain.contracts?.portal // => undefined
```

### mirrorChain

Since 0.0.1. Stability: unstable.

Returns a real chain re-keyed for a local fork of it: local URLs, `testnet: true`, contracts keyed by the parent
chain re-keyed to `sourceId`, and contracts created after `forkBlock` dropped.

```ts
declare function mirrorChain<const chain extends Chain>(
  real: chain,
  parameters: {
    readonly rpcUrl: string
    readonly wsUrl?: string | undefined
    readonly id?: number | undefined
    readonly sourceId?: number | undefined
    readonly forkBlock?: bigint | undefined
  }
): LocalChain<chain, chain["id"]>
```

**Example** (A fork of Base at a block)

```ts
import { mirrorChain } from "devnet/viem"
import { base } from "viem/chains"

const chain = mirrorChain(base, { rpcUrl: "http://127.0.0.1:8546", sourceId: 31337, forkBlock: BigInt(20_000_000) })
chain.id // => 8453
chain.contracts?.multicall3?.address // => "0xca11bde05977b3631167028862be2a173976ca11"
Object.keys(chain.contracts?.portal ?? {}) // => ["31337"]
```

## Models

### LocalChain

Since 0.0.1. Stability: unstable.

A chain template re-keyed for a local node.

```ts
type LocalChain<chain extends Chain, id extends number = number> =
  & Omit<chain, "id" | "name" | "rpcUrls" | "testnet" | "sourceId" | "contracts">
  & {
    readonly id: id
    readonly name: string
    readonly rpcUrls: {
      readonly default: { readonly http: readonly [string]; readonly webSocket?: readonly [string] | undefined }
    }
    readonly testnet: true
    readonly sourceId?: number | undefined
    readonly contracts?: Contracts | undefined
  }
```
