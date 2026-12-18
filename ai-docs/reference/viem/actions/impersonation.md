# devnet/viem/actions/impersonation

Impersonation: send transactions from any address without its key.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions) · [Models](#models)

## Actions

### impersonate

Since 0.0.1. Stability: unstable.

Impersonates an address: transactions from it are signed by the node.

**Details**

Impersonations of one address are counted, so nested ones stop only when the outermost is disposed. Unlike
Foundry's `prank`, the impersonated address is a real sender: it is `tx.origin` too, and pays the gas.

```ts
declare function impersonate(client: Client, parameters: { readonly address: Address }): Promise<ImpersonatedAccount>
```

**Example** (Sending from a keyless address)

```ts
import { impersonate } from "devnet/viem"

await using whale = await impersonate(client, { address: "0x…" })
await client.sendTransaction({ account: whale, to: "0x…", value: 1n })
```

### impersonateSignature

Since 0.0.1. Stability: unstable.

Makes the node accept a signature as if `address` had made it.

```ts
declare function impersonateSignature(
  client: Client,
  parameters: { readonly signature: Hex; readonly address: Address }
): Promise<void>
```

### setAutoImpersonate

Since 0.0.1. Stability: unstable.

Turns automatic impersonation of every sender on or off.

```ts
declare function setAutoImpersonate(client: Client, parameters: { readonly enabled: boolean }): Promise<void>
```

## Models

### ImpersonatedAccount

Since 0.0.1. Stability: unstable.

An impersonated address, usable as `account`. Disposing it (`await using`) stops the impersonation once no other
impersonation of the same address is active.

```ts
type ImpersonatedAccount = JsonRpcAccount & AsyncDisposable & { readonly stop: () => Promise<void> }
```
