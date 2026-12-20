# devnet/modules/canonical

The singletons real code assumes on every chain: the CREATE2 deployer, Multicall3, Permit2, WETH, the Safe
singleton factory and ERC-6492's UniversalSigValidator, at their canonical addresses.

Each is written in place (etched) when its address is empty: no transaction, no block, so time does not move.
That is safe because none of them has constructor storage, and Permit2's EIP-712 domain recomputes itself on
another chain id. Where code already exists (a fork), its hash is checked. WETH is Solady's (MIT), ABI- and
event-compatible with WETH9, which is GPL and does not ship with devnet.

```ts
import { … } from "devnet/modules/canonical"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constants](#constants) · [Constructors](#constructors) · [Models](#models)

## Constants

### opStackWeth

Since 0.0.1. Stability: unstable.

Where WETH goes on OP Stack chains: their predeploy address.

```ts
declare const opStackWeth: Address
```

## Constructors

### canonical

Since 0.0.1. Stability: unstable.

Installs the canonical singletons on a chain: the CREATE2 deployer, Multicall3, Permit2, WETH, the Safe
singleton factory and ERC-6492's UniversalSigValidator, or those in `include`.

**Details**

An empty address gets the singleton's runtime code written in place: no transaction and no block. With
`install: "presigned"`, Multicall3 and the CREATE2 deployer are deployed by their canonical pre-EIP-155
transactions instead (anvil accepts them; each mines a block). Code already at an address must have the singleton's
code hash (`CodeMismatch` otherwise); `onExisting: "keep"` accepts any code. WETH is at `0x4200…0006` on OP Stack
and Base chains and elsewhere at the address its CREATE2 deploy would give (or at `weth.address`). The
UniversalSigValidator (`0x164a…35E9`, as on mainnet, Base and OP Mainnet) checks ECDSA, ERC-1271 and ERC-6492
signatures, those of accounts not deployed yet included. The chain's viem `contracts` gain `multicall3` and
`erc6492Verifier`, so `client.multicall` and `client.verifyHash` use the installed ones.

```ts
declare function canonical<const Chains extends string, const I extends Singleton = Singleton>(
  options: {
    readonly chains: ReadonlyArray<Chains>
    readonly include?: ReadonlyArray<I> | undefined
    readonly install?: "etch" | "presigned" | undefined
    readonly onExisting?: "verify" | "keep" | undefined
    readonly weth?: { readonly address?: Address | undefined } | undefined
  }
): SetupModule.SetupModule<"canonical", Data<I>, {}, never, Chains>
```

**Example** (Singletons on two chains)

```ts
import { createDevnet, defineDevnet, ethereum, opStack } from "devnet"
import { canonical } from "devnet/modules/canonical"

const Local = defineDevnet({
  chains: { l1: ethereum(), op: opStack({ parent: "l1" }) },
  modules: [canonical({ chains: ["l1", "op"] })]
})
await using devnet = await createDevnet(Local)
await devnet.op.canonical.multicall3.read.getChainId()
```

## Models

### Data

Since 0.0.1. Stability: unstable.

What `canonical` leaves on a chain, for the singletons it includes: contracts for those with an ABI, addresses
for the two deployer factories, and whether each was installed or already there.

```ts
type Data<I extends Singleton = Singleton> =
  & Pick<{
    readonly multicall3: ContractRef.ContractRef<typeof multicall3Abi, "multicall3">
    readonly permit2: ContractRef.ContractRef<typeof permit2Abi, "permit2">
    readonly weth: ContractRef.ContractRef<typeof weth.abi, "weth">
    readonly universalSigValidator: ContractRef.ContractRef<typeof universalSigValidatorAbi, "universalSigValidator">
    readonly create2Deployer: Address
    readonly safeSingletonFactory: Address
  }, I>
  & { readonly installed: { readonly [K in I]: "installed" | "existing" } }
```

### Singleton

Since 0.0.1. Stability: unstable.

The singletons `canonical` can install.

```ts
type Singleton =
  | "create2Deployer"
  | "multicall3"
  | "permit2"
  | "weth"
  | "safeSingletonFactory"
  | "universalSigValidator"
```
