# Deploying contracts from build artifacts

Use the artifacts your application already builds with Foundry or Hardhat. Pass the ABI as a literal when you
want TypeScript to check the constructor arguments and the calls on the deployed contract.

Deploy inside the test when the constructor arguments vary. For a deployment that every test needs, put the same
code in a [setup module](../../08_modules/02_write-a-setup-module/index.md).

## Before you start

- A compiled project: `forge build` writes `out/`, Hardhat 3 writes `artifacts/`.
- A declaration, such as `defineDevnet({ chains: { l1: ethereum() } })`.

The examples use two contracts: `Token`, a mock ERC-20 with an open `mint`, and `Vault`, which takes the token's
address in its constructor and holds deposits of it.

## Load an artifact

If two source files declare a contract with the same name, include the source file when selecting the artifact.
This also makes the dependency clear to someone reading the fixture.

[`loadFoundryArtifact`](../../../reference/artifacts.md#loadfoundryartifact) reads one contract from forge's `out`
directory. Pass `abi` to type the artifact and pin it to the ABI your code was written against:

```ts
// src/contracts.ts
import { loadFoundryArtifact } from "devnet/artifacts"
import { parseAbi } from "viem"

export const vaultAbi = parseAbi([
  "constructor(address asset)",
  "function asset() view returns (address)",
  "function balanceOf(address owner) view returns (uint256)",
  "function deposit(uint256 amount)",
  "function withdraw(uint256 amount)",
  "event Deposited(address indexed owner, uint256 amount)",
  "event Withdrawn(address indexed owner, uint256 amount)",
  "error Insufficient(uint256 available, uint256 required)"
])

export const Vault = await loadFoundryArtifact({ out: "out", contract: "Vault.sol:Vault" }, { abi: vaultAbi })
export const Token = await loadFoundryArtifact({ out: "out", contract: "Token.sol:Token" })
```

`Vault` is an `Artifact` typed with `vaultAbi`: its ABI, creation code, runtime code, and link and immutable
references. `Token` has no pinned ABI, so its ABI is typed as viem's `Abi`.

A pinned ABI is compared with the file's functions, events, errors and constructor, in any order. When the
contract changes and the pin does not, loading fails and lists the difference:

```text
ArtifactInvalidError: The artifact out/Vault.sol/Vault.json does not match its pinned ABI: +function pause(), +function paused(), -function sweep(address).
```

A `+` is in the file and missing from the pin; a `-` is in the pin and gone from the file.

For Hardhat, [`loadHardhatArtifact`](../../../reference/artifacts.md#loadhardhatartifact) takes the `artifacts`
directory and reads both `hh3-artifact-1` and `hh-sol-artifact-1` files:

```ts
// src/hardhat.ts
import { loadHardhatArtifact } from "devnet/artifacts"

export const Vault = await loadHardhatArtifact({ artifacts: "artifacts", contract: "Vault.sol:Vault" })
```

`"Vault.sol:Vault"` is looked up in `artifacts/contracts/Vault.sol/` first, then `artifacts/Vault.sol/`. A path
with a folder (`"contracts/vaults/Vault.sol:Vault"`) is used as it is. Both loaders also take the path of the
JSON file as a string.

## Deploy with the chain handle

Every chain handle has `deploy`. Pass the artifact and the constructor arguments:

```ts
// scripts/deploy.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"

import { Token, Vault } from "../src/contracts.ts"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))

const usdc = await devnet.l1.deploy({ artifact: Token, label: "USDC" })
const vault = await devnet.l1.deploy({ artifact: Vault, args: [usdc.address] })

console.log(vault.address, vault.receipt?.status)
console.log(await vault.contract.read.asset())
```

```text
0xe7f1725e7734ce288f8367e1bb143e90bb3f0512 success
0x5FbDB2315678afecb367f032d93F642f64180aa3
```

`deploy` returns the `address`, the `abi`, the transaction's `hash` and `receipt`, and `contract`, a viem
contract instance on the chain's client. The result also stands for the contract in
[assertions](../04_assert-on-chain-results/index.md), which take an object with `abi` and `address`.

`args` is typed from the pinned ABI: it is required exactly when the constructor takes arguments. The deploy is
sent from the chain client's account, the first dev account, unless you pass `account`.

A constructor that reverts rejects with a `DevnetError` whose reason is `ContractReverted`, decoded as in [Debug reverts and traces](../05_debug-reverts-and-traces/index.md).

## Deploy at the same address on every chain

Pass `salt` to deploy through the deterministic deployer (`0x4e59b44847b379578588920ca78fbf26c0b4956c`, which
anvil installs on every fresh chain). The address then depends only on the salt and the init code:

```ts
// scripts/create2.ts
import { createDevnet, defineDevnet, ethereum, opStack } from "devnet"
import { predictAddress } from "devnet/viem"
import { keccak256, toHex } from "viem"

import { Vault } from "../src/contracts.ts"

await using devnet = await createDevnet(
  defineDevnet({ chains: { l1: ethereum(), op: opStack({ parent: "l1" }) } })
)

const salt = keccak256(toHex("vault-v1"))
const asset = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
const onL1 = await devnet.l1.deploy({ artifact: Vault, args: [asset], salt })
const onOp = await devnet.op.deploy({ artifact: Vault, args: [asset], salt })
const again = await devnet.op.deploy({ artifact: Vault, args: [asset], salt })

console.log(onL1.address === onOp.address, predictAddress({ artifact: Vault, args: [asset], salt }) === onL1.address)
console.log(onL1.address, again.hash)
```

```text
true true
0x05389915f443FA0Fe267c4Ecaa0C162EcC199821 undefined
```

[`predictAddress`](../../../reference/viem/actions/deploy.md#predictaddress) computes the address without a chain.
A CREATE2 deploy keeps code that is already at its address, so the third call sends nothing: its `hash` and
`receipt` are `undefined`.

Under CREATE2, `msg.sender` in the constructor is the deployer contract, not your account. Pass owners as
constructor arguments.

## Link libraries

A contract that calls an external library has placeholders in its bytecode. Deploy the library first, then pass
its address in `libraries`:

```ts
// scripts/libraries.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { loadFoundryArtifact } from "devnet/artifacts"

const MathLib = await loadFoundryArtifact({ out: "out", contract: "Linked.sol:MathLib" })
const UsesLib = await loadFoundryArtifact({ out: "out", contract: "Linked.sol:UsesLib" })

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))

const library = await devnet.l1.deploy({ artifact: MathLib })
const usesLib = await devnet.l1.deploy({ artifact: UsesLib, libraries: { "Linked.sol:MathLib": library.address } })

console.log(await usesLib.contract.read.triple([5n]))
```

```text
15n
```

Name a library `"File.sol:Library"`, or by its bare name (`MathLib`) when no other linked library has that name.
The file may be given by its end, so `"Linked.sol:MathLib"` matches `"src/Linked.sol"`.

## Label contracts

Every deploy registers the contract's ABI under a label in the chain's ABI registry: the `label` you pass, or
the artifact's contract name. Traces, decoded logs and reverts use it (`USDC::transferFrom`).

Label contracts you did not deploy, such as a token on a fork, with `label`:

```ts
// scripts/label.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { erc20Abi } from "viem"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))

await devnet.l1.label({ address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", label: "USDC", abi: erc20Abi })
```

Without `abi`, the address gets a name only, and calls to it stay undecoded. The registry belongs to the chain's
client, so a label set in one process is not seen by another.

## Use the viem actions directly

The deploy actions of [`devnet/viem`](../../../reference/viem/actions/deploy.md) take any viem client:
`deployArtifact`, `deterministicDeploy`, `etchArtifact` and `label`. A devnet chain's client also has them bound
as `client.devnet.*`:

```ts
// scripts/etch.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { etchArtifact, getAbiRegistry } from "devnet/viem"

import { Token } from "../src/contracts.ts"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
const client = devnet.l1.client
const usdt = "0x00000000000000000000000000000000000Ca11e"

const usdc = await client.devnet.deployArtifact({ artifact: Token, label: "USDC" })
await etchArtifact(client, { address: usdt, artifact: Token, label: "USDT" })

console.log(usdc.address, await client.getBlockNumber())
console.log(getAbiRegistry(client).lookup(usdt)?.label)
```

```text
0x5fbdb2315678afecb367f032d93f642f64180aa3 1n
USDT
```

[`etchArtifact`](../../../reference/viem/actions/deploy.md#etchartifact) writes the runtime code at an address without
running the constructor: no transaction, no block, so the chain is still at block 1 after the deploy.
[`getAbiRegistry`](../../../reference/viem/registry.md#getabiregistry) returns the registry the label went into. It
refuses a contract with immutables, which only its constructor sets, unless you pass `immutables: "zero"`.

On a client that is not a devnet chain's, the registry is kept per transport, and failing calls are not traced.

## Using Effect

`Artifact.loadFoundry` and `Artifact.loadHardhat` load the same files as effects, failing with an
`ArtifactInvalid` reason. The chain handle's `deploy` takes the same parameters:

```ts
// src/deployVault.ts
import { Artifact, Chain, Devnet } from "devnet/effect"
import { Effect } from "effect"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }) {}

export const deployVault = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  const Token = yield* Artifact.loadFoundry({ out: "out", contract: "Token.sol:Token" })
  const Vault = yield* Artifact.loadFoundry({ out: "out", contract: "Vault.sol:Vault" })

  const usdc = yield* l1.deploy({ artifact: Token, label: "USDC" })
  return yield* l1.deploy({ artifact: Vault, args: [usdc.address] })
})
```

`deployVault` needs the chain, which `Devnet.layer(Local)` provides.

## Configuration options

The parameters of `deploy`, `client.devnet.deployArtifact` and `deployArtifact`:

| Parameter   | What it does                                                               |
| ----------- | -------------------------------------------------------------------------- |
| `artifact`  | The loaded artifact                                                        |
| `args`      | Constructor arguments, typed from the artifact's ABI                       |
| `libraries` | Library addresses by `"File.sol:Library"` or bare name                     |
| `salt`      | Deploy through the deterministic deployer at a CREATE2 address             |
| `label`     | The name in the ABI registry; the artifact's contract name by default      |
| `account`   | The sender: a local account or an address; the client's account by default |
| `value`     | Ether sent to a payable constructor (ignored with `salt`)                  |
| `gas`       | A gas limit instead of viem's estimate                                     |

See [`DeployArtifactParameters`](../../../reference/viem/actions/deploy.md#deployartifactparameters) for the types.

## Common errors

### `ArtifactInvalidError: The artifact out/Vault.sol/Vault.json does not exist`

The path is built from `out` and the contract name. Run `forge build`, check that `out` matches your
`foundry.toml`, and check the `"File.sol:Contract"` spelling. In Effect, the reason is `ArtifactInvalid`.

### `has Vault.0.8.24.json, Vault.0.8.30.json: pass solc to pick one`

forge wrote one file per compiler version. Pass the version you want: `{ out: "out", contract:
"Vault.sol:Vault", solc: "0.8.30" }`.

### `has no creation bytecode (an interface or abstract contract?)`

The name points at an interface or an abstract contract, which cannot be deployed. Load the concrete contract.

### `does not match its pinned ABI`

The contract changed since the ABI was pinned. Update the pinned ABI, or regenerate it, then fix the code the
type errors point at.

### `UnlinkedBytecodeError: The bytecode needs libraries linked`

A library placeholder has no address. The error from `deployArtifact` lists them (`Missing:
Linked.sol:MathLib`); through a chain handle the reason is `ViemFailed` with the same first line. A bare name
that matches two libraries is listed as ambiguous: name it as `"File.sol:Library"`.

### `DeployError` with kind `DeployerMissing`

A `salt` deploy needs the deterministic deployer. anvil installs it unless the chain sets
`disableCreate2Deployer`; on a fork, it must exist on the forked chain.

### `DeployError` with kind `Immutables`

`etchArtifact` skips the constructor, so immutables would stay unset. Deploy the contract instead, or pass
`immutables: "zero"` when zero values are what you want.

## Related guides

- [Debug reverts and traces](../05_debug-reverts-and-traces/index.md)
- [Assert on chain results](../04_assert-on-chain-results/index.md)
- [Modules](../../08_modules/01_modules/index.md): deploy contracts once in a setup module and cache them
- [`devnet/artifacts` reference](../../../reference/artifacts.md)
