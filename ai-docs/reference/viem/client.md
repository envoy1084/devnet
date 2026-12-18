# devnet/viem/client

The viem client of a devnet chain.

`createDevnetClient` returns a real viem `TestClient` in anvil mode with public and wallet actions, the family's
viem actions (OP Stack L2 actions, L1 actions for a chain that OP chains settle on, Tempo actions) and
`client.devnet`. Everything about it is plain viem, so it works wherever viem expects a client.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constants](#constants) · [Constructors](#constructors) · [Models](#models)

## Constants

### clientDefaults

Since 0.0.1. Stability: unstable.

The client settings of every devnet client: no caching, so a block number is never stale after a revert, and
50 ms polling instead of viem's 4 s on local chains.

```ts
declare const clientDefaults: { readonly cacheTime: 0; readonly pollingInterval: 50 }
```

## Constructors

### createDevnetClient

Since 0.0.1. Stability: unstable.

Creates the client of a devnet chain.

**Details**

`family` adds the family's viem actions: OP Stack L2 actions for `opStack` and `base`, Tempo actions for `tempo`.
`l1: true` adds the OP Stack L1 actions (deposits, withdrawals) to a chain that OP chains settle on.

```ts
declare function createDevnetClient<
  const chain extends Chain,
  const F extends Family = "ethereum",
  const L1 extends boolean = false,
  account extends Account | undefined = undefined
>(
  parameters: {
    readonly chain: chain
    readonly transport: DevnetTransport
    readonly family?: F | undefined
    readonly l1?: L1 | undefined
    readonly account?: account | undefined
  }
): ClientFor<F, L1, chain, account>
```

**Example** (A client for an OP Stack chain)

```ts
import { createDevnetClient, devnetTransport, localChain, makeTransportHandle } from "devnet/viem"
import { optimism } from "viem/chains"

const rpcUrl = "http://127.0.0.1:8545"
const handle = makeTransportHandle({ rpcUrl, chain: "op", chainId: 901, family: "opStack" })
const client = createDevnetClient({
  chain: localChain(optimism, { id: 901, rpcUrl }),
  transport: devnetTransport(handle),
  family: "opStack"
})

await client.estimateL1Gas({ account: "0x…", to: "0x…" })
```

## Models

### ActionsFor

Since 0.0.1. Stability: unstable.

The actions of a devnet client of family `F`: anvil's test actions, public and wallet actions, `client.devnet`,
and the family's viem actions.

```ts
type ActionsFor<
  F extends Family,
  L1 extends boolean,
  chain extends Chain,
  account extends Account | undefined = undefined
> =
  & { readonly mode: "anvil" }
  & TestActions
  & PublicActions<DevnetTransport, chain, account>
  & WalletActions<chain, account>
  & DevnetActions
  & (F extends "opStack" | "base" ? PublicActionsL2<chain, account> & WalletActionsL2<chain, account> & OpDevnetActions
    : unknown)
  & (L1 extends true ? PublicActionsL1<chain, account> & WalletActionsL1<chain, account> : unknown)
  & (F extends "tempo" ? TempoActions<chain, account> & TempoDevnetActions : unknown)
```

### ClientFor

Since 0.0.1. Stability: unstable.

The client type of a chain of family `F`; `L1` adds the OP Stack L1 actions to a chain that OP chains settle on.

**Details**

It is the client viem itself infers for `createTestClient(…).extend(…)`, with the actions as its extension, so
`client.extend(…)` keeps every action.

```ts
type ClientFor<
  F extends Family,
  L1 extends boolean,
  chain extends Chain,
  account extends Account | undefined = undefined
> = Client<
  DevnetTransport,
  chain,
  account,
  [...TestRpcSchema<"anvil">, ...DevnetRpcSchema],
  ActionsFor<F, L1, chain, account>
>
```

### DevnetClient

Since 0.0.1. Stability: unstable.

The client of any devnet chain.

```ts
type DevnetClient = ClientFor<Family, boolean, Chain, Account | undefined>
```
