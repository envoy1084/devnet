# Isolation and snapshots

Use `devnet.isolate()` to run part of a script against a temporary copy of the current state. Leaving the scope
reverts the changes, including when the block throws.

The Vitest and Playwright fixtures already do this for each test. You only need an explicit snapshot inside a
test when you want to try several outcomes from the same point.

```ts
// isolate.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { parseEther } from "viem"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
const alice = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"

{
  await using _isolation = await devnet.isolate() // a snapshot, reverted when the block ends
  await devnet.l1.setBalance({ address: alice, value: parseEther("1") })
}

await devnet.l1.client.getBalance({ address: alice }) // => 10000000000000000000000n
```

## Snapshots, reverts and the baseline

The **baseline** is the snapshot devnet takes once every chain and module is ready. [`reset`](../../../reference/effect/Snapshot.md#reset)
returns to it. `snapshot()` takes a new one, and `revert(snapshot)` returns to any snapshot you hold.

Snapshots form a stack. Reverting to a snapshot keeps it usable and drops every snapshot taken after it. A
dropped snapshot or a snapshot from a different devnet fails with `SnapshotNotFound`. Keep the snapshot handle
with the devnet that created it.

```mermaid
flowchart LR
  B[baseline] --> S1[snapshot 1]
  S1 --> S2[snapshot 2]
  S2 -. "revert(snapshot 1)" .-> S1
  S1 -. reset .-> B
```

`reset` never calls `anvil_reset`, which would wipe a loaded state. A chain that cannot revert, because someone
reset it
behind devnet's back, is reloaded in place from the baseline instead. A restart or a crash drops every snapshot,
and
devnet takes a new baseline.

## Isolation participants

Suppose a test submits a user operation and reverts before the bundler includes it. Restoring the chain alone would
leave the operation queued for the next test. The bundler registers as an **isolation participant** so its queue
returns to the same point as the chain.

| Participant                | What a revert restores                                                |
| -------------------------- | --------------------------------------------------------------------- |
| Each chain                 | Its state, blocks and block times, mining mode and timestamp interval |
| Dev bundler (`aa` module)  | Its mempool, receipts, bundling mode and reputation                   |
| Alto or Rundler            | Reset or restarted before their next use                              |
| Paymaster (`aa` module)    | Its policies, so `maxOps` counts per test                             |
| Relayer                    | Its messages and cursors                                              |
| Tempo chain                | The fee payer that `withFeePayer` set                                 |
| Postgres in a Docker stack | Its databases, through template databases                             |

Snapshots are taken chains first; reverts run in the reverse order, chains last. A process module of your own can
register a participant with [`Isolation.registry`](../../../reference/effect/Isolation.md#registry).

## What a revert does not restore

A revert rewinds devnet's processes, not your program:

- Impersonations are stopped, not restored. Impersonate again after a revert.
- State outside the devnet stays: files you wrote, your app's database, caches in your own code.
- Nonces a viem client tracks on its own, such as a nonce manager, can be ahead of the chain. Read them again.
- Snapshot handles taken after the snapshot you reverted to are dropped.

anvil itself forgets the mining mode and the timestamp interval on revert; devnet sets them back and checks that
the
chain's head is the snapshot's.

## Reverts wait for requests in flight

Before it reverts, devnet waits up to 2 seconds ([`Snapshot.QuiesceTimeout`](../../../reference/effect/Snapshot.md#quiescetimeout))
for the devnet's requests in flight. A write that a test left unawaited fails the revert with `IsolationFailed`,
naming
it, instead of landing on the next test's state.

> [!WARNING]
> **Await every write before a test ends.** A request still in flight after 2 seconds fails the revert with an
> `IsolationFailed` whose message says `failed to quiesce` and names the request.

## Isolation in test runners

The Vitest and Playwright integrations isolate every test of a slot, over the slot's control channel. `isolation:
"none"` turns it off. With Effect, [`Snapshot.isolated`](../../../reference/effect/Snapshot.md#isolated) wraps an effect and
`Snapshot.layerIsolated` isolates each test of `@effect/vitest`:

```ts
// isolated.ts
import { Chain, Devnet, Snapshot } from "devnet/effect"
import { Effect } from "effect"
import { parseEther } from "viem"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }) {}

export const test = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  yield* l1.setBalance({ address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", value: parseEther("1") })
}).pipe(Snapshot.isolated(Local))
```

In the per-test cycle each chain holds one outstanding snapshot, so anvil's memory stays flat over thousands of
tests.
See [Test with Vitest](../02_test-with-vitest/index.md) and
[Keep parallel tests reliable](../06_keep-parallel-tests-reliable/index.md).

## Related guides

- [The devnet clock](../../03_chains/06_the-devnet-clock/index.md): why a revert also rewinds time.
- [Test with Vitest](../02_test-with-vitest/index.md): isolation in a real suite.
- [Write a process module](../../08_modules/03_write-a-process-module/index.md): register a participant of your own.
