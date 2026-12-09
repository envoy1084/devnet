# Quickstart

In about ten minutes you go from an empty folder to a running devnet: you send ether, move the clock, revert to a
snapshot, and run the same devnet under Vitest with every test isolated.

## Prerequisites

- Node 24 or later. The scripts use `await using`, which Node 22 cannot parse.
- anvil 1.10.1: `foundryup --install v1.10.1`. See [Installation](installation.md).
- pnpm.

## Create a project

Create a folder, make it an ES module package, and install devnet with its peers and Vitest:

```sh
mkdir devnet-quickstart
cd devnet-quickstart
pnpm init
pnpm pkg set type=module
pnpm add -D devnet effect @effect/platform-node viem vitest
```

Check that devnet finds Node and anvil:

```sh
pnpm exec devnet doctor
```

Output (first rows):

```text
check                  status  detail
node                   ok      24.22.0
anvil                  ok      1.10.1 at /Users/you/.foundry/versions/foundry-rs/foundry/v1.10.1/anvil
ports                  ok      bound 127.0.0.1:62926
```

## Declare and start a devnet

A **declaration** names your chains. Create `devnet.config.ts` with one Ethereum chain called `l1`:

```ts
// devnet.config.ts
import { defineDevnet, ethereum } from "devnet"

export default defineDevnet({ chains: { l1: ethereum() } })
```

Create `start.ts`. It starts the devnet with [`createDevnet`](../reference/devnet.md#createdevnet) and reads the
chain id through the chain's viem client:

```ts
// start.ts
import { createDevnet } from "devnet"
import Local from "./devnet.config.ts"

await using devnet = await createDevnet(Local)

console.log("chain id:", await devnet.l1.client.getChainId())
console.log("rpc url:", devnet.l1.rpcUrl)
console.log("dev accounts:", devnet.accounts.length)
```

Run it:

```sh
node start.ts
```

Output:

```text
chain id: 31337
rpc url: http://127.0.0.1:60642
dev accounts: 10
```

`createDevnet` starts anvil on a free port and resolves once the chain is ready. `devnet.l1` is the chain's
**handle**: its viem `client`, `rpcUrl` and more.

When the `await using` block ends, the devnet stops and anvil exits. Nothing keeps running after the script.

## Send ether between dev accounts

Create `transfer.ts`. It sends 1 ether from the first dev account to the second with viem:

```ts
// transfer.ts
import { createDevnet } from "devnet"
import { formatEther, parseEther } from "viem"
import Local from "./devnet.config.ts"

await using devnet = await createDevnet(Local)
const { client } = devnet.l1
const [alice, bob] = devnet.accounts

const hash = await client.sendTransaction({ account: alice!, to: bob!.address, value: parseEther("1") })
const receipt = await client.waitForTransactionReceipt({ hash })

console.log("status:", receipt.status, "in block", receipt.blockNumber)
console.log("alice:", formatEther(await client.getBalance({ address: alice!.address })))
console.log("bob:", formatEther(await client.getBalance({ address: bob!.address })))
```

Run it:

```sh
node transfer.ts
```

Output:

```text
status: success in block 1n
alice: 9998.999979
bob: 10001
```

`devnet.accounts` are anvil's ten dev accounts, each with 10,000 ether. Their keys are anvil's public test keys: never
use them on a real network.

The client is a plain viem client, so every viem action works on it. Alice paid 1 ether plus the gas.

## Move the clock

Chain time does not follow the wall clock. Create `time.ts`, which reads the time and moves it one day forward:

```ts
// time.ts
import { createDevnet } from "devnet"
import Local from "./devnet.config.ts"

await using devnet = await createDevnet(Local)
const show = (seconds: bigint) => new Date(Number(seconds) * 1000).toISOString()

console.log("now:", show(await devnet.clock.now()))
await devnet.clock.advance("1 day")
console.log("a day later:", show(await devnet.clock.now()))
```

Run it:

```sh
node time.ts
```

Output:

```text
now: 2026-01-01T00:00:00.000Z
a day later: 2026-01-02T00:00:00.000Z
```

A fresh chain starts at 2026-01-01T00:00:00Z on every run, whatever the date is. `advance` mines one block a day
later, so a test of a deadline or a vesting schedule runs in milliseconds. See
[The devnet clock](../concepts/the-devnet-clock.md).

## Snapshot and revert

Create `snapshot.ts`. It takes a snapshot, sends 5 ether and moves the clock, then reverts:

```ts
// snapshot.ts
import { createDevnet } from "devnet"
import { formatEther, parseEther } from "viem"
import Local from "./devnet.config.ts"

await using devnet = await createDevnet(Local)
const { client } = devnet.l1
const [alice, bob] = devnet.accounts
const balanceOfBob = async () => formatEther(await client.getBalance({ address: bob!.address }))

const snapshot = await devnet.snapshot()

const hash = await client.sendTransaction({ account: alice!, to: bob!.address, value: parseEther("5") })
await client.waitForTransactionReceipt({ hash })
await devnet.clock.advance("1 day")
console.log("after the transfer:", await balanceOfBob(), "at block", await client.getBlockNumber())

await devnet.revert(snapshot)
console.log("after the revert:", await balanceOfBob(), "at block", await client.getBlockNumber())
```

Run it:

```sh
node snapshot.ts
```

Output:

```text
after the transfer: 10005 at block 2n
after the revert: 10000 at block 0n
```

The revert removes both blocks: the transfer and the day are gone. It takes milliseconds and restarts nothing.

Test integrations run every test between a snapshot and a revert. See
[Isolation and snapshots](../concepts/isolation-and-snapshots.md).

## Test with Vitest

Create `vitest.config.ts`. The devnet plugin starts the devnet before Vitest's workers start:

```ts
// vitest.config.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({ plugins: [devnet({ config: "./devnet.config.ts" })] })
```

Create `test/transfer.test.ts`. [`devnetTest`](../reference/vitest.md#devnettest) is Vitest's `test` with the devnet,
its chains and a funded account as fixtures:

```ts
// test/transfer.test.ts
import { devnetTest } from "devnet/vitest"
import { parseEther } from "viem"
import { expect } from "vitest"
import Local from "../devnet.config.ts"

const test = devnetTest(Local)

test("sends ether", async ({ devnet, l1, account }) => {
  const bob = devnet.accounts[1]!.address
  await l1.send({ account, to: bob, value: parseEther("1") })
  expect(await l1.client.getBalance({ address: bob })).toBe(parseEther("10001"))
})

test("starts from the baseline", async ({ devnet, l1 }) => {
  const bob = devnet.accounts[1]!.address
  expect(await l1.client.getBalance({ address: bob })).toBe(parseEther("10000"))
})
```

Run the tests:

```sh
pnpm exec vitest run
```

Output:

```text
 RUN  v5.1.2 /Users/you/devnet-quickstart

 Test Files  1 passed (1)
      Tests  2 passed (2)
   Start at  05:31:15
   Duration  1.78s (import 76%, transform 14%, tests 10%)
```

The second test sees 10,000 ether: the first test's transfer was reverted when it ended. Every test starts from the
**baseline**, the snapshot taken when the devnet became ready.

`account` is a fresh key for each test, funded with 100 ether, so tests never share nonces. `l1.send` sends a
transaction and waits for its receipt.

## Next steps

- [How devnet works](how-devnet-works.md): what the plugin and `createDevnet` do.
- [Test with Vitest](../guides/testing/test-with-vitest.md): slots, accounts and failure reports.
- [Declare chains](../guides/chains-and-state/declare-chains.md): add an OP Stack chain or fork a live one.
- [examples/vitest](../../examples/vitest): a complete Vitest project.
