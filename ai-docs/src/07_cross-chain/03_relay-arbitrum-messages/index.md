# Testing Arbitrum messaging

Use `arbitrumMessaging` with an Anvil L1 and a Nitro dev node in Docker. A retryable ticket has separate
submission and execution steps. Check the call on the destination chain after relaying the message.

The Nitro engine and the relayer are experimental. The section on emulation describes which parts of the
protocol a local test exercises.

## Before you start

- A Docker Engine devnet can reach: Docker Desktop, OrbStack, Colima or Podman. See
  [Run chains and services in Docker](../../09_running/02_run-chains-and-services-in-docker/index.md).
- The relayer's modes and `flush()`. See
  [Relay OP Stack deposits and withdrawals](../01_relay-op-stack-deposits-and-withdrawals/index.md).

## Declare an L1 and a Nitro L2

Keep the parent and child RPC clients separate. A retryable ticket is submitted through the parent inbox, while
its effect is visible on the child chain.

Run the L2 on [`nitroDevnode`](../../../reference/docker.md#nitrodevnode) and give `arbitrumMessaging` both chain
names:

```ts
// devnet.config.ts
import { custom, defineDevnet, ethereum } from "devnet"
import { nitroDevnode } from "devnet/docker"
import { arbitrumMessaging, relayer } from "devnet/modules/relayer"

export default defineDevnet({
  chains: {
    l1: ethereum(),
    arb: custom({ backend: nitroDevnode() })
  },
  modules: [relayer({ routes: [arbitrumMessaging({ l1: "l1", l2: "arb" })] })]
})
```

`nitroDevnode()` runs Nitro in dev mode from a pinned image (`offchainlabs/nitro-node:v3.7.1-926f1ab`), prepared
as `nitro-devnode` does: chain id 412346, the dev key as chain owner, an L1 price of 0. The first run pulls the
image.

Nitro in dev mode has no L1 of its own. At start, devnet installs `DevnetArbBridge` on the anvil L1 at
`0x00000000000000000000000000000000000a4b17`, with Arbitrum's `Inbox` signatures. `createDevnet` provides the
container backend the declaration needs.

`arbitrumMessaging` returns two routes: `l1->arb` and `arb->l1`.

## Deposit ETH and relay it

Call `depositEth` on the bridge, then `flush()` the `l1->arb` route:

```ts
// bridge.ts
import { parseAbi } from "viem"

export const bridge = "0x00000000000000000000000000000000000a4b17"
export const bridgeAbi = parseAbi([
  "function depositEth() payable returns (uint256)",
  "function createRetryableTicket(address to, uint256 l2CallValue, uint256 maxSubmissionCost, address excessFeeRefundAddress, address callValueRefundAddress, uint256 gasLimit, uint256 maxFeePerGas, bytes data) payable returns (uint256)"
])
export const arbSys = "0x0000000000000000000000000000000000000064"
export const arbSysAbi = parseAbi([
  "function sendTxToL1(address destination, bytes data) payable returns (uint256)"
])
```

```ts
// deposit.ts
import { createDevnet } from "devnet"
import { parseEther } from "viem"
import { bridge, bridgeAbi } from "./bridge.ts"
import config from "./devnet.config.ts"

await using devnet = await createDevnet(config)
const alice = devnet.l1.accounts[1]! // an anvil dev account
const before = await devnet.arb.client.getBalance({ address: alice.address })

const hash = await devnet.l1.client.writeContract({
  account: alice,
  address: bridge,
  abi: bridgeAbi,
  functionName: "depositEth",
  value: parseEther("2")
})
await devnet.l1.client.waitForTransactionReceipt({ hash })

const [delivery] = await devnet.relayer.flush({ route: "l1->arb" })
console.log(delivery?.message.route, delivery?.receipt?.status)
console.log((await devnet.arb.client.getBalance({ address: alice.address })) - before)
```

```text
l1->arb success
2000000000000000000n
```

The bridge records each deposit as a `MessageDelivered` event. The relayer replays it on Nitro from its own key,
which Nitro's dev account funds at start.

## Send a retryable ticket

`createRetryableTicket` takes Arbitrum's `Inbox` arguments. The relayer makes the L2 call with `to`,
`l2CallValue` and `data`:

```ts
// retryable.ts
import { createDevnet } from "devnet"
import { bridge, bridgeAbi } from "./bridge.ts"
import config from "./devnet.config.ts"

await using devnet = await createDevnet(config)
const alice = devnet.l1.accounts[1]!
const target = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"

const hash = await devnet.l1.client.writeContract({
  account: alice,
  address: bridge,
  abi: bridgeAbi,
  functionName: "createRetryableTicket",
  args: [target, 7n, 0n, alice.address, alice.address, 100_000n, 0n, "0x"],
  value: 7n
})
await devnet.l1.client.waitForTransactionReceipt({ hash })

const [delivery] = await devnet.relayer.flush({ route: "l1->arb" })
console.log(delivery?.receipt?.from)
console.log(await devnet.arb.client.getBalance({ address: target }))
```

```text
0x545bde59d4a9a96f15a91d298127cc5b840012ac
7n
```

The L2 call comes from the relayer's key, not from Alice's aliased address. A contract that checks `msg.sender`
against the aliased L1 sender rejects it.

## Send a message from the L2 to the L1

Call `ArbSys.sendTxToL1` on Nitro, then `flush()` the `arb->l1` route:

```ts
// withdraw.ts
import { createDevnet } from "devnet"
import { parseEther } from "viem"
import { arbSys, arbSysAbi, bridge, bridgeAbi } from "./bridge.ts"
import config from "./devnet.config.ts"

await using devnet = await createDevnet(config)
const alice = devnet.l1.accounts[1]!
const recipient = "0x90F79bf6EB2c4f870365E785982E1f101E93b906"

// ETH in the bridge first: the L1 side of the message pays it out.
const deposit = await devnet.l1.client.writeContract({
  account: alice,
  address: bridge,
  abi: bridgeAbi,
  functionName: "depositEth",
  value: parseEther("2")
})
await devnet.l1.client.waitForTransactionReceipt({ hash: deposit })
await devnet.relayer.flush({ route: "l1->arb" })

const before = await devnet.l1.client.getBalance({ address: recipient })
const hash = await devnet.arb.client.writeContract({
  address: arbSys,
  abi: arbSysAbi,
  functionName: "sendTxToL1",
  args: [recipient, "0x"],
  value: parseEther("0.5")
})
await devnet.arb.client.waitForTransactionReceipt({ hash })

const [delivery] = await devnet.relayer.flush({ route: "arb->l1" })
console.log(delivery?.message.route, delivery?.receipt?.status)
console.log((await devnet.l1.client.getBalance({ address: recipient })) - before)
```

```text
arb->l1 success
500000000000000000n
```

Each `L2ToL1Tx` event of `ArbSys` is executed on the L1 through the bridge, with the call value and data. During
the call, the bridge's `l2ToL1Sender()` returns the L2 sender, as Arbitrum's `Outbox` does, so a receiver can
check who sent the message.

## Local execution and emulation

| Emulated                                                        | Not emulated                                                |
| --------------------------------------------------------------- | ----------------------------------------------------------- |
| `depositEth` and `createRetryableTicket` with `Inbox` arguments | The L2 call from the aliased L1 sender                      |
| `ArbSys.sendTxToL1` executed on the L1 with `l2ToL1Sender()`    | Retryable ticket ids, expiry and `redeem`                   |
| Nitro's own EVM, precompiles and gas, from the real node        | Token gateways, the challenge period and outbox proofs      |
| The relayer's modes, `flush()` and message filters              | Snapshots, `setBalance` and the other anvil cheats on Nitro |

Nitro has no snapshots, so the devnet cannot revert. `devnet.snapshot()`, `isolate()` and `setBalance` on `arb`
fail with `Unsupported`, naming the engine.

> [!WARNING]
> **Give each test file that uses Nitro a devnet of its own.** A devnet with a Nitro chain cannot revert between
> tests, so state from one test reaches the next. See [Test with Vitest](../../02_testing/02_test-with-vitest/index.md).

## Using Effect

[`Platform.layerFor(Local)`](../../../reference/effect/Platform.md#layerfor) provides what `createDevnet` provides:
Node's processes, files and HTTP, the binary resolver, ports, and Docker, which the Nitro chain needs:

```ts
// relay.effect.ts
import { Chain, Container, Devnet, Platform } from "devnet/effect"
import { arbitrumMessaging, relayer } from "devnet/modules/relayer"
import { Effect, Layer } from "effect"

class Local extends Devnet.make("local")
  .add({ l1: Chain.ethereum(), arb: Chain.custom({ backend: Container.nitroDevnode() }) })
  .enable(relayer({ routes: [arbitrumMessaging({ l1: "l1", l2: "arb" })] }))
{}

export const LocalLive = Devnet.layer(Local).pipe(Layer.provide(Platform.layerFor(Local)))

export const relayDeposits = Effect.gen(function*() {
  const devnet = yield* Devnet.tag(Local)
  return yield* devnet.relayer.flush({ route: "l1->arb" })
})
```

## Common errors

### `DockerUnavailable`

devnet found no Docker socket, or the Engine is too old. Start Docker Desktop, OrbStack or Colima, or point
`DOCKER_HOST` at the socket. See [Run chains and services in Docker](../../09_running/02_run-chains-and-services-in-docker/index.md).

### `ContainerFailed` while pulling

The Nitro image could not be pulled. Check the network. On CI, pull the images `Docker.pinnedImages` (from
`devnet/effect`) lists before the tests run.

### `Unsupported … nitro`

A test called a snapshot or an anvil cheat on the Nitro chain. Fund accounts by deposit instead of `setBalance`,
and isolate tests per file.

### `RelayFailed` at delivery

The relayed call reverted. On the L1, the bridge pays an L2-to-L1 message's value out of deposited ETH: deposit
at least that much first.

## Related guides

- [Relay OP Stack deposits and withdrawals](../01_relay-op-stack-deposits-and-withdrawals/index.md)
- [Run chains and services in Docker](../../09_running/02_run-chains-and-services-in-docker/index.md)
- [examples/cross-chain](https://github.com/envoy1084/devnet/tree/main/examples/cross-chain)
