# Test a Safe multisig

An app connected to a Safe through Safe{Wallet} over WalletConnect does not get a transaction hash back. Its
`eth_sendTransaction` and `wallet_sendCalls` create a proposal and answer with the proposal's `safeTxHash`. The
transaction lands later, once enough owners have signed and one of them executes it. `chain.safeWallet` gives a test
that wallet: it deploys a Safe, serves an EIP-1193 provider that behaves like Safe{Wallet}, and lets the test act as
the owners.

The chain needs the Safe contracts. Add the [`safe`](../../../reference/modules/safe.md#safe) module from
`devnet/modules/safe` (see [Deploy the Safe contracts](#deploy-the-safe-contracts)):

```ts
// safe-wallet.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { safe as safeContracts } from "devnet/modules/safe"
import { parseEther } from "viem"

await using devnet = await createDevnet(defineDevnet({
  chains: { l1: ethereum() },
  modules: [safeContracts({ chains: ["l1"], versions: ["1.4.1"] })]
}))
const [alice, bob] = [devnet.accounts[1]!, devnet.accounts[2]!]
const shop = "0x000000000000000000000000000000000000c0de"

const safe = await devnet.l1.safeWallet({ owners: [alice, bob], threshold: 2, autoExecute: true })
await devnet.l1.setBalance({ address: safe.address, value: parseEther("5") })

const { id } = await safe.client.sendCalls({
  calls: [{ to: shop, value: parseEther("1") }, { to: shop, value: parseEther("2") }]
})
const before = await safe.client.getCallsStatus({ id })
before.status // => "pending"

await safe.confirm(id as `0x${string}`, bob.address) // the second owner signs, and the wallet executes
const result = await safe.client.waitForCallsStatus({ id })
result.status // => "success"
await devnet.l1.client.getBalance({ address: shop }) // => 3000000000000000000n
```

Give your app `safe.transport` or `safe.provider` in place of a WalletConnect connector. `safe.client` is a viem
wallet client whose account is the Safe's address, and `safe.requests` lists every method the wallet received.

## What the wallet answers

| Request                  | Answer                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------- |
| `eth_accounts`           | The Safe's address                                                                           |
| `eth_sendTransaction`    | A proposal's `safeTxHash`, never a transaction hash                                          |
| `wallet_sendCalls`       | A proposal's `safeTxHash` as the bundle id. Two calls or more run through MultiSendCallOnly  |
| `wallet_getCallsStatus`  | 100 until executed, then 200 with the `execTransaction` receipt, or 500 (`ExecutionFailure`) |
| `wallet_getCapabilities` | `atomic: "supported"`: a bundle is one Safe transaction                                      |
| `personal_sign`, typed   | Refused with 4200                                                                            |
| anything else            | Forwarded to the node                                                                        |

An app that calls `waitForTransactionReceipt` on the hash `eth_sendTransaction` returns waits forever, as it would
with the real Safe{Wallet}. That is the bug these tests find.

## Act as the owners

Each proposal takes the Safe's next nonce and starts with the first owner's signature. The test plays the other
owners:

| Member             | What it does                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------- |
| `safe.pending`     | The proposals not executed yet: target, value, data, nonce, `safeTxHash` and `confirmations` |
| `safe.propose(tx)` | Proposes `{ to, value, data, operation }` as the first owner would                           |
| `safe.confirm`     | Adds an owner's signature over the `safeTxHash`, in Safe's ECDSA format                      |
| `safe.execute`     | Sends `execTransaction` with the signatures, sorted by owner, as the Safe requires           |

With `autoExecute: true`, the wallet executes a proposal as soon as it has the Safe's threshold of signatures, so a
1-of-1 Safe executes each send before it answers. Without it, nothing lands until the test calls `execute`.
`execute` fails with a `DevnetActionError` while a proposal lacks signatures or an earlier nonce is still pending.

The executor pays the gas: the chain's first dev account, or `executor`. The Safe itself needs ether for the value
it sends.

## Options

| Option        | Default       | Effect                                                                                      |
| ------------- | ------------- | ------------------------------------------------------------------------------------------- |
| `owners`      | required      | The owners' local accounts. The first proposes and confirms each proposal                   |
| `threshold`   | 1             | The confirmations a new Safe needs                                                          |
| `version`     | `"1.4.1"`     | `"1.3.0"` deploys a Safe of that version                                                    |
| `l2`          | `false`       | Uses the L2 singleton, which logs every execution in full                                   |
| `address`     | none          | Attaches to an existing Safe instead of deploying one. Each owner must be one of its owners |
| `autoExecute` | `false`       | Executes a proposal once it has enough signatures                                           |
| `safeTxGas`   | 0             | With more than 0, a failing call is mined and logs `ExecutionFailure` instead of reverting  |
| `saltNonce`   | random        | The proxy's salt, for a Safe at a known address                                             |
| `executor`    | first account | The account that deploys the Safe and sends `execTransaction`                               |

## With Effect

The Effect handle's `safeWallet` returns an effect, and `propose`, `confirm` and `execute` are effects that fail
with a `DevnetError`:

```ts
// safe-wallet-effect.ts
import { Chain, Devnet } from "devnet/effect"
import { safe as safeContracts } from "devnet/modules/safe"
import { Effect } from "effect"
import { parseEther } from "viem"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }).enable(
  safeContracts({ chains: ["l1"], versions: ["1.4.1"] })
) {}

export const approve = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  const [alice, bob] = [l1.accounts[1]!, l1.accounts[2]!]
  const safe = yield* l1.safeWallet({ owners: [alice, bob], threshold: 2 })
  yield* l1.setBalance({ address: safe.address, value: parseEther("1") })

  const safeTxHash = yield* safe.use((client) => client.sendTransaction({ to: bob.address, value: parseEther("1") }))
  yield* safe.confirm(safeTxHash, bob.address)
  return yield* safe.execute(safeTxHash)
})
```

Without a devnet handle, `createSafeWallet(client, options)` from `devnet/viem` builds the same wallet over any
viem client with a chain and a local account.

## Deploy the Safe contracts

`safe({ chains, versions })` deploys each Safe version's contracts at their canonical addresses, with no ERC-4337
contracts: the singleton, the L2 singleton, the proxy factory, MultiSend, MultiSendCallOnly, the compatibility
fallback handler, SignMessageLib and CreateCall. Without `versions` it deploys both 1.3.0 and 1.4.1. They are viem
contracts under `chain.safe`:

```ts
// safe-contracts.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { safe } from "devnet/modules/safe"

await using devnet = await createDevnet(defineDevnet({
  chains: { l1: ethereum() },
  modules: [safe({ chains: ["l1"], versions: ["1.4.1", "1.3.0"] })]
}))

await devnet.l1.safe["1.4.1"].singleton.read.VERSION() // => "1.4.1"
devnet.l1.safe["1.3.0"].proxyFactory.address // => "0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2"
```

They are deployed by replaying their mainnet CREATE2 deploys, through the Safe singleton factory (1.4.1) and the
CREATE2 deployer (1.3.0), whose code is written in place when the chain lacks it. Their constructors run, so each
singleton is locked with a threshold of 1 as on mainnet, and each deploy mines a block. devnet checks every
address's code against the hash mainnet has, and fails with `CodeMismatch` when it differs; `onExisting: "keep"`
accepts any code already there, as on a fork. Each contract is labelled `<id>@<version>` (`safe-singleton@1.4.1`) in
traces. The `aa` module's `safe@1.4.1` account uses the same 1.4.1 contracts.

The module lives apart from [`canonical`](../../05_contracts/02_use-canonical-contracts/index.md) because the Safe
ABIs are costly to type-check: only programs that import `devnet/modules/safe` pay for them.

| Option       | Default              | Effect                                          |
| ------------ | -------------------- | ----------------------------------------------- |
| `versions`   | `["1.3.0", "1.4.1"]` | The Safe versions whose contracts to deploy     |
| `onExisting` | `"verify"`           | `"keep"` accepts any code already at an address |

The contracts are LGPL-3.0 bytecode from `safe-global/safe-smart-account`, kept as data of record: the calldata of
each mainnet deploy transaction, and the hash of the runtime code mainnet has at the address. Their commits and
copyright lines are in
[`THIRD_PARTY_NOTICES.md`](https://github.com/envoy1084/devnet/blob/main/packages/devnet/THIRD_PARTY_NOTICES.md).

## Gotchas

- A proposal executes only at the Safe's current nonce. A pending proposal blocks every later one, as on a real
  Safe.
- With `safeTxGas` 0, a call that fails reverts `execTransaction`: `execute` fails and the proposal stays pending.
  With `autoExecute`, the request that proposed it is rejected.
- The wallet keeps its proposals in memory. Reverting the chain to a snapshot does not forget them.
- Each deploy and execution is a transaction, so the chain must mine on its own (automine, the default).

## Related guides

- [Test batched calls with a wallet](../04_test-batched-calls-with-a-wallet/index.md): an EOA wallet with EIP-5792.
- [Use canonical contracts](../../05_contracts/02_use-canonical-contracts/index.md): Multicall3, Permit2, WETH and the
  deployer factories.
- [Send user operations](../../06_account-abstraction/01_send-user-operations/index.md): Safe as an ERC-4337 account.
