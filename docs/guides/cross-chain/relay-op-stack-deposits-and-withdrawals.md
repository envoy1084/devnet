# Relay OP Stack deposits and withdrawals

This guide moves ETH from an L1 to an OP Stack L2 and back on local anvils, with viem's OP Stack actions unchanged.
The **relayer** is `@stability experimental`.

## Prerequisites

- Node 22.19 or later and anvil 1.10.1. See [Installation](../../getting-started/installation.md).
- A declaration you can extend. See [Declarations and chains](../../concepts/declarations-and-chains.md).

## Declare the bundled superchain

Declare the chains from [`superchain`](../../reference/modules/relayer.md#superchain), then add the
[`relayer`](../../reference/modules/relayer.md#relayer) module with a deposit route and a withdrawal route:

```ts
// devnet.config.ts
import { defineDevnet, ethereum, opStack } from "devnet"
import { opDeposits, opWithdrawals, relayer, superchain } from "devnet/modules/relayer"

const op = superchain({ l2: [901] })

// The OP Stack contracts of chain 901 on the L1: portal, bridges, dispute game factory.
export const l1Contracts = op.l2[901].l1Contracts

export default defineDevnet({
  chains: {
    l1: ethereum(op.l1),
    op: opStack({ parent: "l1", ...op.l2[901] })
  },
  modules: [
    relayer({
      routes: [
        opDeposits({ from: "l1", to: "op" }),
        opWithdrawals({ from: "op", to: "l1" })
      ]
    })
  ]
})
```

`superchain({ l2 })` gives an L1 with chain id 900 and up to five L2s with chain ids 901 to 905. The L1 holds the real
OP Stack contracts of every L2: the portal, the messengers, the bridges, the dispute game factory and the ETH lockbox.

Each L2 starts from an op-deployer genesis with the predeploys, and carries its `l1Contracts`. Pass their addresses to
viem's L1 actions: `portalAddress` and `disputeGameFactoryAddress`. `devnet.op.chain` holds the same addresses at run
time, but its type does not, so `targetChain: devnet.op.chain` does not type-check.

The two routes are named `l1->op` and `op->l1`. Pass `name` to `opDeposits` or `opWithdrawals` to choose another.

## Deposit ETH and relay it

Send the deposit with viem's `depositTransaction` on the L1, then call `flush()`:

```ts
// deposit.ts
import { createDevnet } from "devnet"
import { parseEther } from "viem"
import { getL2TransactionHashes } from "viem/op-stack"
import config, { l1Contracts } from "./devnet.config.ts"

await using devnet = await createDevnet(config)
const alice = devnet.l1.accounts[1]! // an anvil dev account
const before = await devnet.op.client.getBalance({ address: alice.address })

const hash = await devnet.l1.client.depositTransaction({
  account: alice,
  request: { to: alice.address, mint: parseEther("1"), gas: 21_000n },
  portalAddress: l1Contracts.portal
})
const receipt = await devnet.l1.client.waitForTransactionReceipt({ hash })

const [delivery] = await devnet.relayer.flush()
console.log(delivery?.message.route, delivery?.receipt?.status)
console.log(delivery?.destinationTransactionHash === getL2TransactionHashes(receipt)[0])
console.log((await devnet.op.client.getBalance({ address: alice.address })) - before)
```

Output:

```text
l1->op success
true
1000000000000000000n
```

Nothing is relayed until you call `flush()`: `manual` is the default mode. `flush()` returns every delivery it made, in
order.

The L2 transaction is the unsigned `0x7E` deposit op-node would derive from the L1 log. Its hash is the one viem's
`getL2TransactionHashes` predicts, so `waitForTransactionReceipt` on the L2 finds it.

`mint` is the ETH the deposit creates on the L2. `value` is what the L2 call sends from the recipient's L2 balance,
so a deposit with only `value` credits nothing new.

## Withdraw ETH without a proof

The default withdrawal tier, `"replay"`, finalizes each withdrawal on the L1 as soon as you flush. It needs no
proposal, no proof and no waiting:

```ts
// withdraw.ts
import { createDevnet } from "devnet"
import { parseEther } from "viem"
import config, { l1Contracts } from "./devnet.config.ts"

await using devnet = await createDevnet(config)
const alice = devnet.l1.accounts[1]!

// ETH in the lockbox first: the withdrawal takes it out again.
const deposit = await devnet.l1.client.depositTransaction({
  account: alice,
  request: { to: alice.address, mint: parseEther("1"), gas: 21_000n },
  portalAddress: l1Contracts.portal
})
await devnet.l1.client.waitForTransactionReceipt({ hash: deposit })
await devnet.relayer.flush()

const hash = await devnet.op.client.initiateWithdrawal({
  account: alice,
  request: { to: alice.address, value: parseEther("0.25"), gas: 21_000n }
})
const receipt = await devnet.op.client.waitForTransactionReceipt({ hash })

const before = await devnet.l1.client.getBalance({ address: alice.address })
const [delivery] = await devnet.relayer.flush()
console.log(delivery?.message.route, delivery?.receipt?.status)
console.log((await devnet.l1.client.getBalance({ address: alice.address })) - before)
console.log(
  await devnet.l1.client.getWithdrawalStatus({
    receipt,
    portalAddress: l1Contracts.portal,
    disputeGameFactoryAddress: l1Contracts.disputeGameFactory
  })
)
```

Output:

```text
op->l1 success
250000000000000000n
finalized
```

The relayer impersonates the portal, takes the ETH out of the lockbox, sets `l2Sender` for the call and resets it
afterwards. `L2StandardBridge` and `L2CrossDomainMessenger` withdrawals complete on the L1, events included.

The portal marks the withdrawal finalized, so `getWithdrawalStatus` answers `finalized`. The relayer's key pays the
gas, so the recipient receives the exact amount.

## Prove and finalize a withdrawal

Set `tier: "proven"` to test the withdrawal flow your app runs on mainnet: prove, wait, finalize.

```ts
// devnet.proven.ts
import { defineDevnet, ethereum, opStack } from "devnet"
import { opDeposits, opWithdrawals, relayer, superchain } from "devnet/modules/relayer"

const op = superchain({ l2: [901] })

export const l1Contracts = op.l2[901].l1Contracts

export default defineDevnet({
  chains: {
    l1: ethereum(op.l1),
    op: opStack({ parent: "l1", ...op.l2[901] })
  },
  modules: [
    relayer({
      routes: [
        opDeposits({ from: "l1", to: "op" }),
        opWithdrawals({ from: "op", to: "l1", tier: "proven" })
      ]
    })
  ]
})
```

At start, the relayer registers a permissive dispute game, `DevnetDisputeGame` (game type 4242), with the L1's factory
and makes it the respected game type. Each `flush()` of the withdrawal route proposes the L2 output root at the L2 head.
Proving and finalizing are viem's own actions:

```ts
// prove.ts
import { createDevnet } from "devnet"
import { parseEther } from "viem"
import { getWithdrawals } from "viem/op-stack"
import config, { l1Contracts } from "./devnet.proven.ts"

await using devnet = await createDevnet(config)
const alice = devnet.l1.accounts[1]!
const addresses = {
  portalAddress: l1Contracts.portal,
  disputeGameFactoryAddress: l1Contracts.disputeGameFactory
}

const deposit = await devnet.l1.client.depositTransaction({
  account: alice,
  request: { to: alice.address, mint: parseEther("1"), gas: 21_000n },
  portalAddress: addresses.portalAddress
})
await devnet.l1.client.waitForTransactionReceipt({ hash: deposit })
await devnet.relayer.flush({ route: "l1->op" })

const hash = await devnet.op.client.initiateWithdrawal({
  account: alice,
  request: { to: alice.address, value: parseEther("0.1"), gas: 21_000n }
})
const receipt = await devnet.op.client.waitForTransactionReceipt({ hash })
const status = () => devnet.l1.client.getWithdrawalStatus({ receipt, ...addresses })
console.log(await status())

await devnet.relayer.flush({ route: "op->l1" }) // proposes the output root
console.log(await status())

const [withdrawal] = getWithdrawals(receipt)
const game = await devnet.l1.client.getGame({ l2BlockNumber: receipt.blockNumber, ...addresses })
// The proof names the L2 as `targetChain`; the L1 actions take the portal address instead.
const { targetChain: _, ...proof } = await devnet.op.client.buildProveWithdrawal({ withdrawal: withdrawal!, game })
const proved = await devnet.l1.client.proveWithdrawal({
  ...proof,
  account: alice,
  portalAddress: addresses.portalAddress
})
await devnet.l1.client.waitForTransactionReceipt({ hash: proved })
console.log(await status())

await devnet.clock.advance("8 days")
console.log(await status())

const finalized = await devnet.l1.client.finalizeWithdrawal({
  account: alice,
  withdrawal: withdrawal!,
  portalAddress: addresses.portalAddress
})
await devnet.l1.client.waitForTransactionReceipt({ hash: finalized })
console.log(await status())
```

Output:

```text
waiting-to-prove
ready-to-prove
waiting-to-finalize
ready-to-finalize
finalized
```

The portal's 7-day proof maturity delay and the anchor registry's finality delay apply, as on mainnet.
`devnet.clock.advance("8 days")` passes both in one block on every chain. See
[The devnet clock](../../concepts/the-devnet-clock.md).

`devnet.relayer.propose({ route: "op->l1" })` proposes an output root on demand, at the L2 head or at
`l2BlockNumber`.

## Choose when messages move

The relayer has three modes. Pass `mode` to `relayer(...)`, or change it on a running devnet with `setMode`:

| Mode                               | What it relays                                                              |
| ---------------------------------- | --------------------------------------------------------------------------- |
| `"manual"` (default)               | Nothing until `flush()`                                                     |
| `"auto"`                           | Every new message, on each new source block                                 |
| `{ delayed: { blocks, seconds } }` | Only messages older than `blocks` source blocks and `seconds` of chain time |

```ts
// modes.ts
import { createDevnet } from "devnet"
import config from "./devnet.config.ts"

await using devnet = await createDevnet(config)

await devnet.relayer.setMode("auto")
await devnet.relayer.setMode({ delayed: { seconds: 3600 } })
await devnet.clock.advance("1 hour") // messages older than an hour are now ready
await devnet.relayer.flush()
```

A delayed message stays pending until it is ready, and a `flush()` before then delivers nothing. Delayed mode relays
on `flush()` only, unless you add `auto: true`.

In auto mode, wait for one message with `waitFor`, which rejects with `RelayFailed` at its timeout:

```ts
// wait.ts
import { createDevnet } from "devnet"
import { parseEther } from "viem"
import { getL2TransactionHashes } from "viem/op-stack"
import config, { l1Contracts } from "./devnet.config.ts"

await using devnet = await createDevnet(config)
await devnet.relayer.setMode("auto")

const hash = await devnet.l1.client.depositTransaction({
  request: { to: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", mint: parseEther("1"), gas: 21_000n },
  portalAddress: l1Contracts.portal
})
const receipt = await devnet.l1.client.waitForTransactionReceipt({ hash })
const [id] = getL2TransactionHashes(receipt)

const message = await devnet.relayer.waitFor({ id, status: "delivered" }, { timeout: "10 seconds" })
console.log(message.status) // => "delivered"
```

`devnet up` sets the relayer to `auto`, so a dApp running against it sees deposits arrive without a flush. Pass
`--relayer manual` to keep it manual.

## Inspect and steer messages

A message's id is the L2 transaction hash for a deposit and the withdrawal hash for a withdrawal. The relayer handle
gives finer control than `flush()`:

| Member             | What it does                                                            |
| ------------------ | ----------------------------------------------------------------------- |
| `scan()`           | Reads new messages from the source chains, without delivering them      |
| `pending(filter)`  | The messages already observed and not delivered                         |
| `messages(filter)` | Every observed message, by `route`, `status` or `id`                    |
| `deliver(message)` | Delivers one message now, whatever the mode and its delay               |
| `drop(message)`    | Never delivers it; its status becomes `dropped`                         |
| `events()`         | An async iterable of `MessageObserved`, `MessageDelivered` and the rest |

`pending()` only knows messages a `scan()` or a `flush()` has observed. Call `scan()` first to see a message sent since
the last flush.

`flush()` repeats until a round observes nothing new. A deposit whose L2 call starts a withdrawal is relayed in one
call.

The relayer takes part in devnet snapshots. A revert, a `reset()` or the end of an isolated test puts its messages
and cursors back with the chains, so no message is delivered twice. See
[Isolation and snapshots](../../concepts/isolation-and-snapshots.md).

## With Effect

The same relayer is `devnet.relayer` on the Effect handle, with effects instead of Promises:

```ts
// relay.effect.ts
import { Backend, Chain, Devnet } from "devnet/effect"
import { opDeposits, opWithdrawals, relayer, superchain } from "devnet/modules/relayer"
import { Effect, Layer } from "effect"

const op = superchain({ l2: [901] })

class Local extends Devnet.make("local")
  .add({ l1: Chain.ethereum(op.l1), op: Chain.opStack({ parent: "l1", ...op.l2[901] }) })
  .enable(relayer({ routes: [opDeposits({ from: "l1", to: "op" }), opWithdrawals({ from: "op", to: "l1" })] }))
{}

export const LocalLive = Devnet.layer(Local).pipe(Layer.provide(Backend.layerProcess))

export const relayAll = Effect.gen(function*() {
  const devnet = yield* Devnet.tag(Local)
  const deliveries = yield* devnet.relayer.flush({ route: "l1->op" })
  return deliveries.map((delivery) => delivery.destinationTransactionHash)
})
```

## Options

| Option            | Default    | What it does                                                   |
| ----------------- | ---------- | -------------------------------------------------------------- |
| `routes`          | (required) | The routes to relay; arrays of routes are flattened            |
| `mode`            | `"manual"` | When the relayer relays                                        |
| `maxFlushRounds`  | `16`       | Scan-and-deliver rounds one `flush()` may take before it fails |
| `deliveryTimeout` | 10 seconds | How long one delivery may take                                 |

`opWithdrawals` also takes `tier` (`"replay"` or `"proven"`). Both routes take `name`. See
[`devnet/modules/relayer`](../../reference/modules/relayer.md) and
[`Relayer`](../../reference/effect/Relayer.md) for every member.

## Troubleshooting

### A deposit credits nothing on the L2

The deposit sets `value` but not `mint`. `mint` creates ETH on the L2; `value` moves ETH the recipient already holds
there.

### `flush()` returns no deliveries

The messages are not ready in delayed mode, or they were dropped. Check `await devnet.relayer.messages()` for their
`status` and `readyAt`.

### `RelayFailed` at delivery

The delivery transaction reverted on the destination. The error names the route, the message, and the decoded
revert. A withdrawal of more ETH than deposits brought in reverts with `ETHLockbox_InsufficientBalance()`: deposit
first.

### `RelayFailed` at flushing

Every round of `flush()` observed new messages, `maxFlushRounds` times in a row. Two routes are relaying messages back
and forth; fix the contracts, or raise `maxFlushRounds` if the chain of messages is long but finite.

### `flush()` rejects naming `l1Contracts`

The L2 was declared without `l1Contracts`, so the relayer cannot find the portal. The error reads
`chain "op" has no portal on "l1": declare it with l1Contracts`. Spread `op.l2[901]` from `superchain()` into
`opStack(...)`. The declaration starts without them: the first `flush()` after a new L1 block fails.

## Next steps

- [Relay Superchain interop messages](relay-superchain-interop-messages.md)
- [Relay Arbitrum messages](relay-arbitrum-messages.md)
- [The devnet clock](../../concepts/the-devnet-clock.md)
- [examples/cross-chain](../../../examples/cross-chain)
