# Debugging failures in parallel tests

First run the failing test by itself. Then run the same files with the worker count and shuffle seed from CI. A
failure that follows the order of the files points to shared state. A failure that follows load is a reason to
inspect outstanding work.

Keep the original assertion while you narrow down the first unexpected RPC result. A retry can make both kinds
of failure disappear.

## Before you start

- A Vitest suite on the devnet plugin, set up as in [Test with Vitest](../02_test-with-vitest/index.md), or a Playwright suite
  set up as in [Test a dApp with Playwright](../04_test-a-dapp-with-playwright/index.md).
- devnet with Node 22.19 or later and anvil 1.10.1.

## Identifying the source of a failure

Compare the state the failing test expects at its first read with the state the worker actually sees. An
unexpected nonce at this point usually predates the action under test.

| Cause                | What goes wrong                                                                  |
| -------------------- | -------------------------------------------------------------------------------- |
| Shared state         | One test's balance, approval or deployment is still there when the next one runs |
| Shared accounts      | Two tests send from one key, and one gets a nonce the other already used         |
| Wall-clock time      | A deadline passes or not depending on how long the run took                      |
| Polling for receipts | A test reads before the transaction is mined, or after another block moved state |
| Order                | A test passes only after another test, so shuffling or a retry breaks it         |

Check the RPC URL of every client used by the test. A helper that still connects to the node on port 8545
bypasses the worker’s isolation.

## Run one slot per worker

Each Vitest or Playwright worker gets a **slot**: a devnet of its own, started by global setup. Workers never
share a node, so a test in one worker cannot see a write from another.

Tests on one slot run one at a time. A test marked `test.concurrent` fails at once instead of corrupting another
test's state:

```ts
// test/concurrent.test.ts
import { devnetTest } from "devnet/vitest"
import Local from "./devnet.ts"

const test = devnetTest(Local)

test.concurrent("reads the block number", async ({ l1 }) => {
  await l1.client.getBlockNumber()
})
```

```text
 FAIL  test/concurrent.test.ts > reads the block number
DevnetError: concurrent tests on one devnet is not supported by a devnet slot, whose tests run one at a time; remove test.concurrent, or use isolation "none" with your own locking
```

Remove `test.concurrent`. For more parallelism, run more slots: see the worker budget in [Test with Vitest](../02_test-with-vitest/index.md#understand-slots-and-the-worker-budget).

The declaration the tests import:

```ts
// test/devnet.ts
import { defineDevnet, ethereum } from "devnet"

export default defineDevnet({ chains: { l1: ethereum() } })
```

## Isolating chain state

Every test runs between a **snapshot** and a revert of the whole slot. The revert puts back the chains, the dev
bundler's mempool, paymaster policies, Tempo sponsors, module state and the **devnet clock**. A test never needs
an `afterEach` that undoes its writes.

Keep isolation on. With `isolation: "none"`, a test sees what earlier tests wrote, and its result depends on
their order. See [Isolation and snapshots](../05_isolation-and-snapshots/index.md).

Await every write before returning from the test. During teardown devnet waits for tracked requests to finish.
If a request exceeds the [isolation timeout](../05_isolation-and-snapshots/index.md#reverts-wait-for-requests-in-flight), the revert fails. A
timer in your own application can still start a new request after teardown, so cancel background work in the
fixture that started it.

## Send from the test's own account

The `account` fixture is a fresh key for every test, every repeat and every retry, funded on every chain without
a transaction. No two tests share a nonce or a balance:

```ts
// test/accounts.test.ts
import { devnetTest } from "devnet/vitest"
import { expect } from "vitest"
import Local from "./devnet.ts"

const test = devnetTest(Local)
const seen = new Set<string>()

test.for([1, 2, 3])("gives test %i an account of its own", async (_, { l1, account }) => {
  expect(seen.has(account.address)).toBe(false)
  seen.add(account.address)

  expect(await l1.client.getTransactionCount({ address: account.address })).toBe(0)
})
```

Sending from a dev account such as `devnet.l1.accounts[0]` works, but it is shared by every test on the slot.
Use `account`, or derive another key with `devnet.accounts.derive("alice")` inside the test. See [Accounts and funding](../../04_accounts/01_accounts-and-funding/index.md).

## Testing deadlines

Chain time moves only with blocks. Every chain starts at 2026-01-01T00:00:00Z and adds a fixed interval per
block, so block `n` has the same timestamp on every run. A test that checks a deadline moves the clock itself:

```ts
// test/deadline.test.ts
import { devnetTest } from "devnet/vitest"
import { expect } from "vitest"
import Local from "./devnet.ts"

const test = devnetTest(Local)

test("a week later is exactly a week later", async ({ devnet }) => {
  const start = await devnet.clock.now()
  const later = await devnet.clock.advance("7 days")

  expect(later - start).toBe(7n * 86_400n)
})
```

Never `setTimeout` to let time pass, and never compare chain time with `Date.now()`. See [The devnet clock](../../03_chains/06_the-devnet-clock/index.md).

## Let sends return when they are mined

A chain handle's `send` and `deploy` return once the transaction is mined, with its receipt, through anvil's
synchronous send methods. There is no polling interval for another block to slip into. In immediate mode the dev
bundler sends each bundle before `eth_sendUserOperation` returns, and the Playwright wallet mines a transaction
before the page sees its hash.

A reverted `send` rejects with the decoded revert instead of returning a failed receipt, so a test cannot read
on as if it succeeded.

## Stress-test your suite

Start with a shuffled run. Use the original worker count so that the same files can overlap.

```sh
pnpm vitest run --repeats 20 --sequence.shuffle
```

`--repeats 20` runs each test again 20 times, and each repeat gets a new `account`. `--sequence.shuffle`
randomises the order of files and tests, which finds a test that passes only after another one. Start a second
run in another terminal at the same time: the two runs compete for cores, which finds a test that depends on
timing.

When a run fails, rerun it in the same order with the printed seed:

```sh
pnpm vitest run --repeats 20 --sequence.shuffle --sequence.seed 1796775072266
```

The seed reproduces the order of the tests. It cannot reproduce the order in which two processes finish an RPC
request. If the same seed sometimes passes, compare the first differing RPC call across the two reports.

## Read the failure report

A failing test carries a `devnet` annotation: the decoded revert, the deepest reverting frame of its trace, the
slot's log lines and the JSON-RPC calls since the test began. A failure outside the test body, such as in a
hook, writes the same report to `.devnet/vitest/reports/` and prints its path.

Read it from the end:

1. `rpc (<chain>)`: the calls the test made, in order. A call you did not expect, or one missing, is often the
   cause.
2. `trace (deepest reverting frame)`: the contract call that reverted, with its arguments.
3. `revert`: the error the chain returned, decoded with the chain's labels.

When you report a flaky test, include the annotation, the seed and the slot log. See [Test with Vitest](../02_test-with-vitest/index.md#read-the-failure-report) for a full report.

## Common errors

### `Unsupported`: a worker with `VITEST_POOL_ID` n

The run has more workers than slots, usually because a second Vitest project shares the plugin's global setup.
Give that project its own plugin, or raise `slots`.

### The manifest was produced from a different declaration

The worker imported another declaration than the one the plugin's `config` names. Import the same module in the
tests and the plugin, and restart the run.

### `ModuleFailed`: setup returns data that cannot be stored

A setup module's data holds a value that cannot cross to the workers: a function, a `Date`, a `Map` or a class
instance. The message names the path, such as `data.at is a Date`. Return JSON-safe data; bigints and contract
references are allowed.

### Several Vitest projects slow each other down

Each project with the plugin starts its own slots, sized to the whole machine. Lower `slots` in each project, or
set `budget: { cores }` to the share of cores each one should use.

### `Unsupported`: a sponsor function

The `aa` module's paymaster runs in the main process, and workers reach it over HTTP. A policy with a `sponsor`
function cannot cross processes, so `setPolicy` with one fails in a worker. Use `sponsor: "always"` or
`"never"`, with `senders` and `maxOps`.

### A test passes alone and fails in the full run

Check that isolation is enabled and that all clients use the worker’s chain. Also check application caches,
database rows and nonce managers that outlive the test.

### A test fails only under load

Compare the time spent in startup with the time spent in the test body. Check for an unawaited write or a poll
that ends before a receipt arrives. Move chain time only for deadlines measured by the contract.

## Related guides

- [Test with Vitest](../02_test-with-vitest/index.md)
- [Test with @effect/vitest](../03_test-with-effect-vitest/index.md)
- [Isolation and snapshots](../05_isolation-and-snapshots/index.md)
- [Troubleshooting](../../10_debugging/03_troubleshooting/index.md)
