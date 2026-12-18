# Testing Superchain interop

Use `superchainInterop` to exercise a call from one OP Stack L2 to another. The relayer checks the initiating
event against the source chain before executing the message.

Keep the source log and its identifier together. Changing one field gives you a negative test for a message that
should never reach the destination. This API is experimental.

## Before you start

- The bundled superchain and the relayer's modes. See
  [Relay OP Stack deposits and withdrawals](../01_relay-op-stack-deposits-and-withdrawals/index.md).

## Declare two L2s with the interop route

Use the same dependency set on both chains. A separate route is created for each direction, so you can test the
reply as well as the original message.

```ts
// devnet.config.ts
import { defineDevnet, ethereum, opStack } from "devnet"
import { relayer, superchain, superchainInterop } from "devnet/modules/relayer"

const op = superchain({ l2: [901, 902] })

export default defineDevnet({
  chains: {
    l1: ethereum(op.l1),
    op: opStack({ parent: "l1", ...op.l2[901] }),
    op2: opStack({ parent: "l1", ...op.l2[902] })
  },
  modules: [relayer({ routes: [superchainInterop({ chains: ["op", "op2"], validate: "strict" })] })]
})
```

`superchainInterop` returns one route per ordered pair of chains: `op->op2` and `op2->op`. The chains listed
form the
**dependency set**: a message from any other chain is invalid.

The chains need the interop predeploys, `L2ToL2CrossDomainMessenger` and `CrossL2Inbox`. The L2s of
`superchain()` have them active.

## Send a message and relay it

The messenger is the `L2ToL2CrossDomainMessenger` predeploy, at the same address on every L2:

```ts
// messenger.ts
import { parseAbi } from "viem"

export const messenger = "0x4200000000000000000000000000000000000023"
export const messengerAbi = parseAbi([
  "struct Identifier { address origin; uint256 blockNumber; uint256 logIndex; uint256 timestamp; uint256 chainId; }",
  "function sendMessage(uint256 _destination, address _target, bytes _message) returns (bytes32)",
  "function relayMessage(Identifier _id, bytes _sentMessage) payable returns (bytes)",
  "function successfulMessages(bytes32) view returns (bool)"
])
```

Call `sendMessage` on the source chain's messenger, then `flush()`:

```ts
// send.ts
import { createDevnet } from "devnet"
import config from "./devnet.config.ts"
import { messenger, messengerAbi } from "./messenger.ts"

await using devnet = await createDevnet(config)

const hash = await devnet.op.client.writeContract({
  address: messenger,
  abi: messengerAbi,
  functionName: "sendMessage",
  args: [902n, "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", "0x"]
})
await devnet.op.client.waitForTransactionReceipt({ hash })

const [delivery] = await devnet.relayer.flush()
console.log(delivery?.message.route, delivery?.message.status, delivery?.receipt?.status)

const relayed = await devnet.op2.client.readContract({
  address: messenger,
  abi: messengerAbi,
  functionName: "successfulMessages",
  args: [delivery!.message.id]
})
console.log(relayed)
```

```text
op->op2 delivered success
true
```

Each `SentMessage` log becomes a `relayMessage` call on the destination's messenger, with the `CrossL2Inbox`
checksum in the transaction's access list. The relayer's key sends it and is funded on every destination.

A message's id is the messenger's message hash, the key of `successfulMessages`. A message relayed twice reverts
on chain with `MessageAlreadyRelayed`, as on a real Superchain.

## Understand what the relayer validates

anvil does not check interop identifiers, so the relayer checks them before it relays. Each check has a name,
which appears in the error:

| Check                   | Fails when                                                        |
| ----------------------- | ----------------------------------------------------------------- |
| `unknown-source-chain`  | The identifier's chain id is not a chain of the devnet            |
| `not-in-dependency-set` | The source chain is not in the route's `chains`                   |
| `log-missing`           | No log of `origin` exists at the identifier's block and log index |
| `payload-mismatch`      | The log's topics and data differ from the relayed payload         |
| `timestamp-mismatch`    | The source block's timestamp differs from the identifier's        |

A message that fails a check is not relayed: `flush()` rejects with a `DevnetError` whose reason is
[`InvalidMessage`](../../../reference/effect/DevnetError.md#invalidmessage), naming the route, the message and the
check.

## Refuse forged messages sent by hand

With `validate: "strict"`, the relayer also checks every `relayMessage` transaction anyone sends to the route's
chains. A test that relays a forged identifier itself sees the refusal instead of anvil accepting the message:

```ts
// forge.ts
import { createDevnet } from "devnet"
import { BaseError, type Hex, keccak256, parseAbi } from "viem"
import config from "./devnet.config.ts"
import { messenger, messengerAbi } from "./messenger.ts"

const inbox = "0x4200000000000000000000000000000000000022"
const inboxAbi = parseAbi([
  "struct Identifier { address origin; uint256 blockNumber; uint256 logIndex; uint256 timestamp; uint256 chainId; }",
  "function calculateChecksum(Identifier _id, bytes32 _msgHash) pure returns (bytes32)"
])

interface Identifier {
  readonly origin: Hex
  readonly blockNumber: bigint
  readonly logIndex: bigint
  readonly timestamp: bigint
  readonly chainId: bigint
}

await using devnet = await createDevnet(config)

const hash = await devnet.op.client.writeContract({
  address: messenger,
  abi: messengerAbi,
  functionName: "sendMessage",
  args: [902n, "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", "0x"]
})
await devnet.op.client.waitForTransactionReceipt({ hash })

// The relayer has observed the message: take its identifier and claim it came from chain 903.
const [message] = await devnet.relayer.scan()
const { identifier, payload } = message!.payload as { identifier: Identifier; payload: Hex }
const forged = { ...identifier, chainId: 903n }
const checksum = await devnet.op2.client.readContract({
  address: inbox,
  abi: inboxAbi,
  functionName: "calculateChecksum",
  args: [forged, keccak256(payload)]
})

try {
  await devnet.op2.client.writeContract({
    address: messenger,
    abi: messengerAbi,
    functionName: "relayMessage",
    args: [forged, payload],
    accessList: [{ address: inbox, storageKeys: [checksum] }],
    gas: 1_000_000n
  })
} catch (error) {
  const refused = (error as BaseError).walk((cause) => (cause as Error).name === "InvalidInteropMessageError")
  console.log((refused as BaseError).shortMessage)
}
```

```text
The interop message 0x2a2b16cb95eb5583e7333fcb0568e9583d1349926976c287d24291c929e38784 is invalid (not-in-dependency-set).
```

The transaction is refused before it reaches anvil, so nothing is mined. On a viem client the refusal is the
`InvalidInteropMessageError` in the error's cause chain; through a chain's `use` in Effect it is a `DevnetError`
whose reason is `InvalidMessage`.

The default, `validate: "relayer"`, checks only the messages the relayer relays.

## Relay messages that depend on each other

A target that reverts with `RequiredMessageNotSuccessful(bytes32)` needs another message first. The relayer
**parks**
the message: its status becomes `parked` and its `dependency` names the message it waits for.

Once the dependency is delivered, the parked message is retried, in the same `flush()` when both are pending. A
message someone else relayed first counts as delivered.

```ts
// parked.ts
import { createDevnet } from "devnet"
import config from "./devnet.config.ts"

await using devnet = await createDevnet(config)
// send messages as in send.ts

await devnet.relayer.flush()
for (const message of await devnet.relayer.messages({ status: "parked" })) {
  console.log(message.id, "waits for", message.dependency)
}
```

A message whose dependency never comes stays parked. Drop it with `devnet.relayer.drop(message, { reason })`
when the test expects that.

## Configuration options

| Option     | Default     | What it does                                                                    |
| ---------- | ----------- | ------------------------------------------------------------------------------- |
| `chains`   | (required)  | The L2s to connect, which form the dependency set; one route per ordered pair   |
| `validate` | `"relayer"` | `"strict"` also checks `relayMessage` transactions sent to the chains by anyone |

The relayer's own options (`mode`, `maxFlushRounds`, `deliveryTimeout`) are in
[`relayer`](../../../reference/modules/relayer.md#relayer).

## Common errors

### `InvalidMessage` from `flush()`

An observed message failed one of the relayer's checks; the `check` field names it. `not-in-dependency-set`
means a message names a chain missing from `superchainInterop({ chains })`: add the chain.

### `InvalidInteropMessageError` from a client

`validate: "strict"` refused a `relayMessage` transaction your code sent with an identifier that does not match
a log. Take the identifier from the relayer's message (`message.payload.identifier`) instead of building it.

### A message stays `parked`

Its target needs a message that was never sent, or was dropped. Check `message.dependency`, send that message,
or drop the parked one.

### `RelayFailed` at delivery

The target reverted with an error other than `RequiredMessageNotSuccessful`. The error carries the decoded
revert; fix the target or the message.

## Related guides

- [Relay OP Stack deposits and withdrawals](../01_relay-op-stack-deposits-and-withdrawals/index.md)
- [Isolation and snapshots](../../02_testing/05_isolation-and-snapshots/index.md)
- [Errors](../../10_debugging/02_errors/index.md)
- [examples/cross-chain](https://github.com/envoy1084/devnet/tree/main/examples/cross-chain)
