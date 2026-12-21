# devnet/modules/safe

Safe's contracts of v1.3.0 and v1.4.1 at their canonical addresses, without ERC-4337: the singleton and its L2
variant, the proxy factory, MultiSend, MultiSendCallOnly, the compatibility fallback handler, SignMessageLib and
CreateCall.

Each is deployed by replaying its mainnet CREATE2 deploy, not written in place: the singletons' constructors write
storage. A module of its own, apart from `canonical`, because typing the Safe ABIs is costly: only programs that
import it check them.

```ts
import { … } from "devnet/modules/safe"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Models](#models)

## Constructors

### safe

Since 0.0.1. Stability: unstable.

Deploys Safe's contracts of each version in `versions` (both by default) on a chain, without ERC-4337.

**Details**

Each version's singleton, L2 singleton, proxy factory, MultiSend, MultiSendCallOnly, compatibility fallback
handler, SignMessageLib and CreateCall are deployed at their canonical addresses by replaying their mainnet CREATE2
deploys, through the Safe singleton factory (1.4.1) or the CREATE2 deployer (1.3.0), whose code is written in place
when it is missing. They are typed as `safe["1.4.1"].singleton` and so on. Code already at an address must have the
contract's code hash (`CodeMismatch` otherwise); `onExisting: "keep"` accepts any code. `chain.safeWallet` deploys
Safes from them.

**Gotchas**

The contracts are deployed by transactions: one block each, mined during setup.

```ts
declare function safe<const Chains extends string, const V extends Version = Version>(
  options: {
    readonly chains: ReadonlyArray<Chains>
    readonly versions?: ReadonlyArray<V> | undefined
    readonly onExisting?: "verify" | "keep" | undefined
  }
): SetupModule.SetupModule<"safe", Data<V>, {}, never, Chains>
```

**Example** (Safe 1.4.1 on a chain)

```ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { safe } from "devnet/modules/safe"

const Local = defineDevnet({
  chains: { l1: ethereum() },
  modules: [safe({ chains: ["l1"], versions: ["1.4.1"] })]
})
await using devnet = await createDevnet(Local)
await devnet.l1.safe["1.4.1"].singleton.read.VERSION()
// => "1.4.1"
```

## Models

### Contracts

Since 0.0.1. Stability: unstable.

One Safe version's contracts, at their canonical addresses, each labelled `<id>@<version>`
(`safe-singleton@1.4.1`): the singleton and its L2 variant (which also logs each execution), the proxy factory,
MultiSend, MultiSendCallOnly, the compatibility fallback handler, SignMessageLib and CreateCall.

```ts
type Contracts<V extends Version = Version> = {
  readonly [R in Role]: ContractRef.ContractRef<
    typeof SafeAbis[`${typeof exports[V][R]}Abi`],
    `${typeof labels[R]}@${V}`
  >
}
```

### Data

Since 0.0.1. Stability: unstable.

What `safe` leaves on a chain: the contracts of each version it deployed.

```ts
type Data<V extends Version = Version> = { readonly [K in V]: Contracts<K> }
```

### Version

Since 0.0.1. Stability: unstable.

The Safe versions `safe` can deploy.

```ts
type Version = "1.3.0" | "1.4.1"
```
