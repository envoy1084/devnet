# Keep parallel tests reliable

This guide shows why chain tests flake when they run in parallel, what devnet does about each cause, and how to
stress-test your suite until a flaky test shows itself.

## Prerequisites

- A Vitest suite on the devnet plugin, set up as in [Test with Vitest](test-with-vitest.md), or a Playwright suite
  set up as in [Test a dApp with Playwright](test-a-dapp-with-playwright.md).
- devnet with Node 22.19 or later and anvil 1.10.1.

## Know why tests flake on a shared chain

Most flaky chain tests come from one of five causes:

| Cause                | What goes wrong                                                                  |
| -------------------- | -------------------------------------------------------------------------------- |
| Shared state         | One test's balance, approval or deployment is still there when the next one runs |
| Shared accounts      | Two tests send from one key, and one gets a nonce the other already used         |
| Wall-clock time      | A deadline passes or not depending on how long the run took                      |
| Polling for receipts | A test reads before the transaction is mined, or after another block moved state |
| Order                | A test passes only after another test, so shuffling or a retry breaks it         |

devnet removes each cause by default. The rest of this guide shows how, and how to check that your own tests do not
bring one back.

## Run one slot per worker

Each Vitest or Playwright worker gets a **slot**: a devnet of its own, started by global setup. Workers never share a
node, so a test in one worker cannot see a write from another.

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

Output:

```text
 FAIL  test/concurrent.test.ts > reads the block number
DevnetError: concurrent tests on one devnet is not supported by a devnet slot, whose tests run one at a time; remove test.concurrent, or use isolation "none" with your own locking
```

Remove `test.concurrent`. For more parallelism, run more slots: see the worker budget in
[Test with Vitest](test-with-vitest.md#understand-slots-and-the-worker-budget).

The declaration the tests import:

```ts
// test/devnet.ts
import { defineDevnet, ethereum } from "devnet"

export default defineDevnet({ chains: { l1: ethereum() } })
```

## Rely on isolation, not cleanup

Every test runs between a **snapshot** and a revert of the whole slot. The revert puts back the chains, the dev
bundler's mempool, paymaster policies, Tempo sponsors, module state and the **devnet clock**. A test never needs an
`afterEach` that undoes its writes.

Keep isolation on. With `isolation: "none"`, a test sees what earlier tests wrote, and its result depends on their
order. See [Isolation and snapshots](../../concepts/isolation-and-snapshots.md).

Await every write before the test ends. The revert runs when the test returns, and a write still in flight can land
after it, on the next test's state.

## Send from the test's own account

The `account` fixture is a fresh key for every test, every repeat and every retry, funded on every chain without a
transaction. No two tests share a nonce or a balance:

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

Sending from a dev account such as `devnet.l1.accounts[0]` works, but it is shared by every test on the slot. Use
`account`, or derive another key with `devnet.accounts.derive("alice")` inside the test. See
[Accounts and funding](../../concepts/accounts-and-funding.md).

## Move chain time, never wait for it

Chain time moves only with blocks. Every chain starts at 2026-01-01T00:00:00Z and adds a fixed interval per block, so
block `n` has the same timestamp on every run. A test that checks a deadline moves the clock itself:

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

Never `setTimeout` to let time pass, and never compare chain time with `Date.now()`. See
[The devnet clock](../../concepts/the-devnet-clock.md).

## Let sends return when they are mined

A chain handle's `send` and `deploy` return once the transaction is mined, with its receipt, through anvil's
synchronous send methods. There is no polling interval for another block to slip into. The dev bundler sends each
bundle before `eth_sendUserOperation` returns, and the Playwright wallet mines a transaction before the page sees its
hash.

A reverted `send` rejects with the decoded revert instead of returning a failed receipt, so a test cannot read on as
if it succeeded.

## Stress-test your suite

Run the suite many times, in a random order, with two runs at once:

```sh
pnpm vitest run --repeats 20 --sequence.shuffle
```

Output:

```text
 RUN  v5.1.2 /Users/you/app
      Running tests with seed "1796775072266"

 Test Files  1 passed (1)
      Tests  2 passed (2)
```

`--repeats 20` runs each test again 20 times, and each repeat gets a new `account`. `--sequence.shuffle` randomises the
order of files and tests, which finds a test that passes only after another one. Start a second run in another
terminal at the same time: the two runs compete for cores, which finds a test that depends on timing.

When a run fails, rerun it in the same order with the printed seed:

```sh
pnpm vitest run --repeats 20 --sequence.shuffle --sequence.seed 1796775072266
```

> [!TIP]
> **Run the stress command in CI before you merge a new test file.** A flaky test is cheapest to fix while its author
> still remembers it.

## Read the failure report

A failing test carries a `devnet` annotation: the decoded revert, the deepest reverting frame of its trace, the slot's
log lines and the JSON-RPC calls since the test began. A failure outside the test body, such as in a hook, writes the
same report to `.devnet/vitest/reports/` and prints its path.

Read it from the end:

1. `rpc (<chain>)`: the calls the test made, in order. A call you did not expect, or one missing, is often the
   cause.
2. `trace (deepest reverting frame)`: the contract call that reverted, with its arguments.
3. `revert`: the error the chain returned, decoded with the chain's labels.

When you report a flaky test, include the annotation, the seed and the slot log. See
[Test with Vitest](test-with-vitest.md#read-the-failure-report) for a full report.

## Troubleshooting

### `Unsupported`: a worker with `VITEST_POOL_ID` n

The run has more workers than slots, usually because a second Vitest project shares the plugin's global setup. Give
that project its own plugin, or raise `slots`.

### The manifest was produced from a different declaration

The worker imported another declaration than the one the plugin's `config` names. Import the same module in the tests
and the plugin, and restart the run.

### `ModuleFailed`: setup returns data that cannot be stored

A setup module's data holds a value that cannot cross to the workers: a function, a `Date`, a `Map` or a class
instance. The message names the path, such as `data.at is a Date`. Return JSON-safe data; bigints and contract
references are allowed.

### Several Vitest projects slow each other down

Each project with the plugin starts its own slots, sized to the whole machine. Lower `slots` in each project, or set
`budget: { cores }` to the share of cores each one should use.

### `Unsupported`: a sponsor function

The `aa` module's paymaster runs in the main process, and workers reach it over HTTP. A policy with a `sponsor`
function cannot cross processes, so `setPolicy` with one fails in a worker. Use `sponsor: "always"` or `"never"`,
with `senders` and `maxOps`.

### A test passes alone and fails in the full run

The test depends on state another test left: isolation is off, or it reads a dev account other tests also use.
Turn isolation on and send from `account`.

### A test fails only under load

The test waits on wall-clock time, such as a `setTimeout` or a polling deadline. Move the devnet clock instead, and
use the receipt `send` returns.

## Next steps

- [Test with Vitest](test-with-vitest.md)
- [Test with @effect/vitest](test-with-effect-vitest.md)
- [Isolation and snapshots](../../concepts/isolation-and-snapshots.md)
- [Troubleshooting](../../troubleshooting.md)
