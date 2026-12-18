# devnet/viem/actions/blockEnv

The next block's environment and the chain id.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions)

## Actions

### setChainId

Since 0.0.1. Stability: unstable.

Changes the node's chain id.

**Gotchas**

The client's `chain.id` does not change; transactions signed for the old id are rejected.

```ts
declare function setChainId(client: Client, parameters: { readonly id: number }): Promise<void>
```

### setNextBlockParentBeaconBlockRoot

Since 0.0.1. Stability: unstable.

Sets the parent beacon block root of the next block.

```ts
declare function setNextBlockParentBeaconBlockRoot(client: Client, parameters: { readonly root: Hex }): Promise<void>
```

### setNextBlockPrevRandao

Since 0.0.1. Stability: unstable.

Sets `block.prevrandao` of the next block.

```ts
declare function setNextBlockPrevRandao(client: Client, parameters: { readonly value: Hex }): Promise<void>
```
