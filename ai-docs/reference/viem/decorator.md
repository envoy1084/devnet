# devnet/viem/decorator

`client.devnet.*`: the anvil methods viem has no action for.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Decorators](#decorators) · [Models](#models)

## Decorators

### devnetActions

Since 0.0.1. Stability: unstable.

Returns the decorator that adds `client.devnet` to any client of an anvil node.

```ts
declare function devnetActions(): <
  transport extends Transport,
  chain extends Chain | undefined,
  account extends Account | undefined
>(client: Client<transport, chain, account>) => DevnetActions
```

### opDevnetActions

Since 0.0.1. Stability: unstable.

Returns the decorator that adds `client.devnet.injectDeposit` to a client of an OP Stack or Base node that already
has `devnetActions()`.

```ts
declare function opDevnetActions(): <
  transport extends Transport,
  chain extends Chain | undefined,
  account extends Account | undefined
>(client: Client<transport, chain, account> & DevnetActions) => OpDevnetActions & DevnetActions
```

### tempoDevnetActions

Since 0.0.1. Stability: unstable.

Returns the decorator that adds `client.devnet.tempo` to a client of a Tempo node that already has
`devnetActions()`.

**Details**

viem merges decorators shallowly, so this keeps the existing `client.devnet` members and adds `tempo` to them.

```ts
declare function tempoDevnetActions(): <
  transport extends Transport,
  chain extends Chain | undefined,
  account extends Account | undefined
>(client: Client<transport, chain, account> & DevnetActions) => TempoDevnetActions & DevnetActions
```

## Models

### DevnetActions

Since 0.0.1. Stability: unstable.

The actions under `client.devnet`.

```ts
type DevnetActions = {
  readonly devnet: DevnetNamespace
}
```

### DevnetNamespace

Since 0.0.1. Stability: unstable.

The members of `client.devnet`: every standalone action of `devnet/viem`, bound to the client.

```ts
type DevnetNamespace =
  & { readonly [Name in Exclude<keyof typeof actions, GenericAction>]: Bound<(typeof actions)[Name]> }
  & {
    readonly deployArtifact: <const abi extends Abi>(
      parameters: DeployArtifactParameters<abi>
    ) => Promise<DeployArtifactReturnType<abi, Client>>
    readonly deterministicDeploy: <const abi extends Abi>(
      parameters: Parameters<typeof deterministicDeploy<abi>>[1]
    ) => ReturnType<typeof deterministicDeploy<abi>>
    readonly simulateAt: <const calls extends ReadonlyArray<unknown>>(
      options: SimulateAtOptions<calls>
    ) => Promise<SimulateAtResult<calls>>
  }
```

### OpDevnetActions

Since 0.0.1. Stability: unstable.

The OP Stack actions under `client.devnet` (OP Stack and Base chains).

```ts
type OpDevnetActions = {
  readonly devnet: { readonly injectDeposit: Bound<typeof injectDeposit> }
}
```

### TempoDevnetActions

Since 0.0.1. Stability: unstable.

The Tempo actions under `client.devnet.tempo`, on Tempo clients only.

```ts
type TempoDevnetActions = {
  readonly devnet: { readonly tempo: TempoNamespace }
}
```

### TempoNamespace

Since 0.0.1. Stability: unstable.

The members of `client.devnet.tempo`.

```ts
type TempoNamespace = { readonly [Name in keyof typeof tempoActions]: Bound<(typeof tempoActions)[Name]> }
```
