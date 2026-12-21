# Using contracts at canonical addresses

Use the canonical module when an SDK expects a contract such as Permit2 or Multicall3 at a known address. This
lets you exercise the SDK's normal address resolution on a fresh chain.

On a fork, check the code already deployed at the address before assuming the local version is in use.

See [Modules](../../08_modules/01_modules/index.md) for how devnet caches the deployment.

## Declare the canonical module

Enable the module on the chains used by the SDK. Installing Permit2 on the source chain has no effect on an
approval made on the destination chain.

Add [`canonical`](../../../reference/modules/canonical.md#canonical) with the chains that need the singletons:

```ts
// test/devnet.ts
import { defineDevnet, ethereum, opStack } from "devnet"
import { canonical } from "devnet/modules/canonical"

export const Local = defineDevnet({
  chains: { l1: ethereum(), op: opStack({ parent: "l1" }) },
  modules: [canonical({ chains: ["l1", "op"] })]
})
```

Each singleton's runtime code is written at its address when the address is empty: no transaction and no block,
so chain time does not move.

## Find the addresses

| Singleton              | Address                                                                                                              | On the handle                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Multicall3             | `0xcA11bde05977b3631167028862bE2a173976CA11`                                                                         | `canonical.multicall3`            |
| Permit2                | `0x000000000022D473030F116dDEE9F6B43aC78BA3`                                                                         | `canonical.permit2`               |
| WETH                   | `0x4200000000000000000000000000000000000006` on OP Stack and Base, else `0xB1D2eEbDD971833a8eF24310f85eACD3527F88A5` | `canonical.weth`                  |
| CREATE2 deployer       | `0x4e59b44847b379578588920ca78fbf26c0b4956c`                                                                         | `canonical.create2Deployer`       |
| Safe singleton factory | `0x914d7Fec6aaC8cd542e72Bca78B30650d45643d7`                                                                         | `canonical.safeSingletonFactory`  |
| UniversalSigValidator  | `0x164af34fAF9879394370C7f09064127C043A35E9`                                                                         | `canonical.universalSigValidator` |

WETH has no single canonical address. On OP Stack and Base chains it takes the predeploy address. Elsewhere it
sits where a CREATE2 deploy from devnet would put it, the same on every chain, unless `weth: { address }` names
another.

`installed` says what devnet wrote and what it found:

```ts
// test/installed.ts
import { createDevnet } from "devnet"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)

devnet.l1.canonical.installed
// => {
//   create2Deployer: "existing",
//   multicall3: "installed",
//   permit2: "installed",
//   safeSingletonFactory: "installed",
//   universalSigValidator: "installed",
//   weth: "installed"
// }
```

anvil already has the CREATE2 deployer, so devnet checks its code and keeps it.

## Call the singletons

Multicall3, Permit2, WETH and the UniversalSigValidator are viem contracts with their full ABIs, under `canonical`
and in the chain's `contracts`:

```ts
// test/weth.ts
import { createDevnet } from "devnet"
import { parseEther } from "viem"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)
const { canonical } = devnet.l1
const alice = await devnet.accounts.derive("weth: alice")

await devnet.l1.send({ account: alice, to: canonical.weth.address, value: parseEther("2") })
await canonical.weth.read.balanceOf([alice.address]) // => 2000000000000000000n

await devnet.l1.client.multicall({
  contracts: [
    { ...canonical.weth, functionName: "balanceOf", args: [alice.address] },
    { ...canonical.weth, functionName: "symbol" }
  ],
  allowFailure: false
}) // => [2000000000000000000n, "WETH"]

await canonical.permit2.read.allowance([alice.address, canonical.weth.address, alice.address]) // => [0n, 0, 0]
```

`client.multicall` works because the module points the chain's viem `contracts.multicall3` at the installed
Multicall3.

## Verify signatures of accounts not deployed yet

The UniversalSigValidator is ERC-6492's singleton, at its address on mainnet, Base and OP Mainnet. Contracts that
accept a signature from an account before it exists, such as ENS's reverse registrars, call it there. The module
points the chain's viem `contracts.erc6492Verifier` at it, so `verifyHash` and `verifyMessage` check an
ERC-6492-wrapped signature against the installed validator:

```ts
// test/counterfactual.ts
import { createDevnet } from "devnet"
import { type Address, type Hex, keccak256, toHex } from "viem"

import { Local } from "./devnet.ts"

await using devnet = await createDevnet(Local)
declare const account: Address // a smart account's CREATE2 address, before its deploy
declare const signature: Hex // its owner's signature, wrapped with the factory call (`serializeErc6492Signature`)

await devnet.l1.client.verifyHash({ address: account, hash: keccak256(toHex("hello")), signature }) // => true
```

The check runs in an `eth_call`, so the account stays undeployed.

WETH is Solady's WETH: ABI- and event-compatible with WETH9, which devnet does not ship because it is GPL.

Permit2's EIP-712 domain uses the chain's own id, so signatures for one chain are refused on another, as on
mainnet. Reverts decode by name, such as `InvalidSignatureLength` or `LengthMismatch`.

## Install only some singletons

`include` picks the singletons. `Data` has only the ones you include, so reading another is a type error:

```ts
// test/partial.ts
import { defineDevnet, ethereum } from "devnet"
import { canonical } from "devnet/modules/canonical"

export const Lean = defineDevnet({
  chains: { l1: ethereum() },
  modules: [canonical({ chains: ["l1"], include: ["multicall3", "permit2"] })]
})
```

## Install on a fork

On a fork the singletons already exist. devnet compares each one's code hash with the code it ships and fails
with `CodeMismatch` when they differ. `onExisting: "keep"` accepts whatever code is there:

```ts
// test/forked.ts
import { defineDevnet, ethereum, fork } from "devnet"
import { canonical } from "devnet/modules/canonical"

export const Forked = defineDevnet({
  chains: { l1: ethereum({ source: fork({ url: process.env.ETH_RPC!, blockNumber: 21_000_000n }) }) },
  modules: [canonical({ chains: ["l1"], onExisting: "keep" })]
})
```

## Deploy the Safe contracts

`safe: ["1.4.1", "1.3.0"]` deploys each Safe version's contracts at their canonical addresses, with no ERC-4337
contracts: the singleton, the L2 singleton, the proxy factory, MultiSend, MultiSendCallOnly, the compatibility
fallback handler, SignMessageLib and CreateCall. They are viem contracts under `canonical.safe`:

```ts
// test/safe.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { canonical } from "devnet/modules/canonical"

await using devnet = await createDevnet(defineDevnet({
  chains: { l1: ethereum() },
  modules: [canonical({ chains: ["l1"], safe: ["1.4.1", "1.3.0"] })]
}))

await devnet.l1.canonical.safe["1.4.1"].singleton.read.VERSION() // => "1.4.1"
devnet.l1.canonical.safe["1.3.0"].proxyFactory.address // => "0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2"
```

Unlike the singletons, they are deployed by replaying their mainnet CREATE2 deploys, through the Safe singleton
factory (1.4.1) and the CREATE2 deployer (1.3.0). Their constructors run, so each singleton is locked with a
threshold of 1 as on mainnet, and each deploy mines a block. devnet checks every address's code against the hash
mainnet has. Each contract is labelled `<id>@<version>` (`safe-singleton@1.4.1`) in traces. The `aa` module's
`safe@1.4.1` account uses the same 1.4.1 contracts. To act as a Safe in a test, see
[Test a Safe multisig](../../04_accounts/05_test-a-safe-multisig/index.md).

## Configuration options

| Option       | Default    | Effect                                                                                                           |
| ------------ | ---------- | ---------------------------------------------------------------------------------------------------------------- |
| `include`    | all six    | The singletons to install                                                                                        |
| `install`    | `"etch"`   | `"presigned"` deploys Multicall3 and the CREATE2 deployer by their pre-EIP-155 transactions, mining a block each |
| `onExisting` | `"verify"` | `"keep"` accepts any code already at an address                                                                  |
| `weth`       | none       | `{ address }` puts WETH at another address                                                                       |
| `safe`       | none       | The Safe versions (`"1.3.0"`, `"1.4.1"`) whose contracts to deploy                                               |

A presigned deploy fails with `DeployFailed` when its signer has already sent a transaction on the chain.

## Where the bytecode comes from

devnet ships each singleton's runtime code as data, built from its source at a pinned commit, and checks the
code hash after installing it:

| Bytecode               | License   | Source                                     |
| ---------------------- | --------- | ------------------------------------------ |
| CREATE2 deployer       | Unlicense | `Arachnid/deterministic-deployment-proxy`  |
| Multicall3             | MIT       | `mds1/multicall3`                          |
| Permit2                | MIT       | `Uniswap/permit2`                          |
| Safe singleton factory | MIT       | `safe-fndn/safe-singleton-factory`         |
| UniversalSigValidator  | CC0-1.0   | `AmbireTech/signature-validator`           |
| WETH                   | MIT       | `Vectorized/solady`, `src/tokens/WETH.sol` |
| Safe 1.3.0 and 1.4.1   | LGPL-3.0  | `safe-global/safe-smart-account`           |

The Safe contracts are data of record too: the calldata of each mainnet deploy transaction, and the hash of the
runtime code mainnet has at the address.

devnet itself is Apache-2.0, and the bytecode keeps its own license. The commits and copyright lines are in
[`THIRD_PARTY_NOTICES.md`](https://github.com/envoy1084/devnet/blob/main/packages/devnet/THIRD_PARTY_NOTICES.md),
and the license texts in [`LICENSES/`](https://github.com/envoy1084/devnet/tree/main/packages/devnet/LICENSES).

## Common errors

### `CodeMismatch`

An address already has code with another hash, usually on a fork or a loaded state: `permit2 at 0x0000…8BA3 has
code hash 0x…, expected 0x…`. Pass `onExisting: "keep"` to use the code that is there.

### `ChainDoesNotSupportContract` from `client.multicall`

`include` leaves out `multicall3`, so the chain's viem `contracts` has no Multicall3. Add it to `include`.

## Related guides

- [Add tokens and price feeds](../../04_accounts/03_add-tokens-and-price-feeds/index.md)
- [Fund accounts and tokens](../../04_accounts/02_fund-accounts-and-tokens/index.md)
- [Capture real contract state](../03_capture-real-contract-state/index.md)
