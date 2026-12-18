# devnet/effect/ContractRef

Contract references: the address, ABI and label of a contract a setup module deployed or adopted.

A reference is plain data, so it can sit in a setup module's returned data, be cached with the chain's state and
cross a process boundary in a manifest. Where the module's outputs appear (`devnet.app.vault`,
`devnet.app.contracts.vault`), every reference is rehydrated into a viem contract instance bound to that chain's
client.

```ts
import { ContractRef } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Guards](#guards) · [Models](#models)

## Constructors

### make

Since 0.0.1. Stability: unstable.

Creates a contract reference.

```ts
declare function make<const abi extends Abi, const label extends string>(
  params: {
    readonly label: label
    readonly abi: abi
    readonly address: Address
    readonly chainId: number
    readonly codeHash?: Hash | undefined
  }
): ContractRef<abi, label>
```

**Example** (A reference to a deployed token)

```ts
import { ContractRef } from "devnet/effect"
import { erc20Abi } from "viem"

const usdc = ContractRef.make({
  label: "USDC",
  abi: erc20Abi,
  address: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
  chainId: 31337
})

usdc.label // => "USDC"
ContractRef.isContractRef(usdc) // => true
```

## Guards

### isContractRef

Since 0.0.1. Stability: unstable.

Checks whether a value is a contract reference.

```ts
declare function isContractRef(u: unknown): u is ContractRef
```

## Models

### Clients

Since 0.0.1. Stability: unstable.

The clients a rehydrated contract is bound to: the chain's client, which signs with its first dev account, so
`write` needs no `account`.

```ts
interface Clients {
  readonly public: PublicClient
  readonly wallet: WalletClient<Transport, Chain, Account>
}
```

### Contract

Since 0.0.1. Stability: unstable.

A rehydrated contract: viem's contract instance (`read`, `write`, `simulate`, …) with its label.

```ts
type Contract<abi extends Abi, label extends string = string> =
  & GetContractReturnType<abi, Clients, Address>
  & { readonly label: label }
```

### ContractRef

Since 0.0.1. Stability: unstable.

A contract on one chain: its address, ABI, label (unique on the chain) and the hash of its deployed code.

```ts
interface ContractRef<out abi extends Abi = Abi, out label extends string = string>
  extends Pipeable.Pipeable, Inspectable.Inspectable
{
  readonly [TypeId]: typeof TypeId
  readonly address: Address
  readonly abi: abi
  readonly label: label
  readonly chainId: number
  readonly codeHash: Hash | undefined
}
```

**Members**

- `label`: Its name on the chain: the key in `devnet.<chain>.contracts`, and the name revert traces print.
- `codeHash`: `keccak256` of the deployed code, checked when cached state is loaded.

### In

Since 0.0.1. Stability: unstable.

The references anywhere in a module's data, as a union.

```ts
type In<T> = T extends ContractRef<Abi, string> ? T
  : T extends string | number | boolean | bigint | null | undefined ? never
  : T extends ReadonlyArray<infer E> ? In<E>
  : { readonly [K in keyof T]-?: In<T[K]> }[keyof T]
```

### Rehydrated

Since 0.0.1. Stability: unstable.

A module's data as its outputs show it: every `ContractRef` replaced by its viem contract instance, arrays and
records walked, other values unchanged.

```ts
type Rehydrated<T> = T extends ContractRef<infer abi, infer label> ? Contract<abi, label>
  : T extends string | number | boolean | bigint | null | undefined ? T
  : T extends ReadonlyArray<infer E> ? ReadonlyArray<Rehydrated<E>>
  : { readonly [K in keyof T]: Rehydrated<T[K]> }
```
