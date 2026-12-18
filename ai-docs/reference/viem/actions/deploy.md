# devnet/viem/actions/deploy

Deploying artifacts: a plain deploy, a CREATE2 deploy through the deterministic deployer, the address either gives,
and etching runtime code. Every deployed or etched contract is registered under its label in the chain's ABI
registry, so traces and reverts name it.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Actions](#actions) · [Constants](#constants) · [Models](#models) · [Utils](#utils)

## Actions

### deployArtifact

Since 0.0.1. Stability: unstable.

Deploys an artifact, linking `libraries` first, and returns a viem contract instance. With `salt`, it deploys
through the deterministic deployer instead. A reverting constructor rejects with the revert decoded.

```ts
declare function deployArtifact<
  const abi extends Abi,
  chain extends Chain | undefined,
  account extends Account | undefined
>(
  client: Client<Transport, chain, account>,
  parameters: DeployArtifactParameters<abi>
): Promise<DeployArtifactReturnType<abi, Client<Transport, chain, account>>>
```

### deterministicDeploy

Since 0.0.1. Stability: unstable.

Deploys an artifact through the deterministic deployer: the address depends only on the deployer, the salt and the
init code, so it is the same on every chain. Code already there is kept (`deployed: false`), which makes it
idempotent on forks and loaded states. Fails with `DeployError` when the deployer is missing or no code appears.

```ts
declare function deterministicDeploy<const abi extends Abi>(
  client: Client,
  parameters: {
    readonly artifact: Artifact<abi>
    readonly args?: ContractConstructorArgs<abi> | undefined
    readonly salt: Hex
    readonly deployer?: Address | undefined
    readonly libraries?: Libraries | undefined
    readonly label?: string | undefined
    readonly account?: Account | Address | undefined
    readonly gas?: bigint | undefined
  }
): Promise<{ readonly address: Address; readonly deployed: boolean; readonly hash: Hash | undefined }>
```

### etchArtifact

Since 0.0.1. Stability: unstable.

Writes an artifact's runtime code (linked) at an address without running its constructor: no transaction, no
block. An artifact with immutables is refused (the constructor would set them) unless `immutables: "zero"`, which
keeps them zero.

```ts
declare function etchArtifact(
  client: Client,
  parameters: {
    readonly address: Address
    readonly artifact: Artifact
    readonly libraries?: Libraries | undefined
    readonly immutables?: "reject" | "zero" | undefined
    readonly label?: string | undefined
  }
): Promise<void>
```

### label

Since 0.0.1. Stability: unstable.

Names an address in the chain's ABI registry, with its ABI when given, so traces, logs and reverts that touch it are
decoded and labelled.

```ts
declare function label(
  client: Client,
  parameters: { readonly address: Address; readonly label: string; readonly abi?: Abi | undefined }
): void
```

## Constants

### deterministicDeployer

Since 0.0.1. Stability: unstable.

Arachnid's deterministic deployment proxy, which anvil installs on fresh chains.

```ts
declare const deterministicDeployer: Address
```

## Models

### DeployArtifactParameters

Since 0.0.1. Stability: unstable.

The parameters of `deployArtifact`.

```ts
type DeployArtifactParameters<abi extends Abi> =
  & {
    readonly artifact: Artifact<abi>
    readonly libraries?: Libraries | undefined
    readonly salt?: Hex | undefined
    readonly label?: string | undefined
    readonly account?: Account | Address | undefined
    readonly value?: bigint | undefined
    readonly gas?: bigint | undefined
  }
  & ArgsOf<abi>
```

**Members**

- `salt`: Deploy through the deterministic deployer with this salt (see `deterministicDeploy`).
- `label`: The name traces and reverts use; the artifact's contract name by default.

### DeployArtifactReturnType

Since 0.0.1. Stability: unstable.

A deployed contract: its address, the transaction (none when a CREATE2 deploy found it already there) and a viem
contract instance on the client.

```ts
interface DeployArtifactReturnType<abi extends Abi, client extends Client> {
  readonly address: Address
  readonly abi: abi
  readonly hash: Hash | undefined
  readonly receipt: TransactionReceipt | undefined
  readonly contract: GetContractReturnType<abi, client>
}
```

**Members**

- `abi`: The artifact's ABI, so the result can stand for the contract in assertions.

## Utils

### predictAddress

Since 0.0.1. Stability: unstable.

The address a deploy gives: CREATE2 through a deployer (the deterministic deployer by default) with a salt, or
CREATE from an account at a nonce.

```ts
declare function predictAddress(
  parameters: {
    readonly kind?: "create2" | undefined
    readonly artifact: Artifact
    readonly args?: ReadonlyArray<unknown> | undefined
    readonly salt: Hex
    readonly deployer?: Address | undefined
    readonly libraries?: Libraries | undefined
  } | { readonly kind: "create"; readonly from: Address; readonly nonce: bigint }
): Address
```

**Example** (The CREATE address of an account's first deploy)

```ts
import { predictAddress } from "devnet/viem"

const address = predictAddress({
  kind: "create",
  from: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  nonce: BigInt(0)
})
address // => "0x5FbDB2315678afecb367f032d93F642f64180aa3"
```
