# Writing integration tests with @effect/vitest

Use `DevnetTest.layer` to provide the worker's devnet to an Effect test suite. Pass `isolate: true` so that each
test has its own snapshot and funded account. Without it, the block's tests share the devnet's state.

Use the devnet clock for block timestamps. Use `TestClock` for scheduling inside the Effect program.

## Before you start

- Vitest 5.1 or later and `@effect/vitest` 4.2.1 or later: `pnpm add -D vitest @effect/vitest`.
- The devnet plugin in your Vitest config, set up as in [Test with Vitest](../02_test-with-vitest/index.md#add-the-plugin).
  Without it, each worker starts a devnet of its own.

[examples/effect-vitest](https://github.com/envoy1084/devnet/tree/main/examples/effect-vitest) runs this setup end to end.

## Declare the devnet

The declaration is also the service identifier used by `Devnet.chain`. Import it from the same module in the
test and in the configuration.

```ts
// test/devnet.ts
import { Chain, Devnet } from "devnet/effect"

export default class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }) {}
```

```ts
// vitest.config.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({ plugins: [devnet({ config: "./test/devnet.ts" })] })
```

## Attach with `DevnetTest.layer`

[`DevnetTest.layer`](../../../reference/vitest/DevnetTest.md#layer) is `@effect/vitest`'s `layer` over the worker's
devnet. Pass `isolate: true` to isolate each test:

```ts
// test/treasury.test.ts
import { assert } from "@effect/vitest"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import { Effect } from "effect"
import { parseEther } from "viem"
import Local from "./devnet.ts"

const treasury = "0x000000000000000000000000000000000000dEaD"

DevnetTest.layer(Local, { isolate: true })("treasury", (it) => {
  it.effect("pays the treasury", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Local, "l1")
      const account = yield* DevnetTest.TestAccount

      yield* l1.send({ account, to: treasury, value: parseEther("1") })

      const balance = yield* l1.use((client) => client.getBalance({ address: treasury }))
      assert.strictEqual(balance, parseEther("1"))
    }))

  it.effect("starts from the baseline", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Local, "l1")

      const balance = yield* l1.use((client) => client.getBalance({ address: treasury }))
      assert.strictEqual(balance, 0n)
    }))
})
```

```sh
pnpm vitest run --reporter=verbose
```

`DevnetTest.layer` attaches to the worker's **slot** and starts nothing. Its tests get the devnet's services, so
`Devnet.chain`, `Snapshot` and `ChainClock` work in every `it.effect`.

With `isolate: true`, each test runs between a **snapshot** and a revert. The revert covers every chain and
every participant of the slot (bundler mempools, paymaster policies, modules), because the main process that
owns the slot does it. Isolation costs about 10 ms a test.

## Share state between tests

`DevnetTest.layer(Local)` without `isolate` shares the devnet's state between the block's tests: what one test
writes, the next one sees, and there is no `TestAccount`. Use it for reads, or for a sequence of tests that
builds on what came before, such as an indexer that cannot follow a revert.

To isolate only some tests of a shared block, nest
[`DevnetTest.isolated`](../../../reference/vitest/DevnetTest.md#isolated) around them. `isolate: true` does the
same for the whole block:

```ts
// test/mixed.test.ts
import { assert } from "@effect/vitest"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import { Effect } from "effect"
import Local from "./devnet.ts"

DevnetTest.layer(Local)("mixed", (it) => {
  it.effect("reads the chain id", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Local, "l1")

      assert.strictEqual(yield* l1.use((client) => client.getChainId()), l1.chainId)
    }))

  it.layer(DevnetTest.isolated(Local), { buildPerTest: true })((it) => {
    it.effect("writes and reverts", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Local, "l1")
        const account = yield* DevnetTest.TestAccount

        yield* l1.setBalance({ address: account.address, value: 1n })
      }))
  })
})
```

Leave out `buildPerTest: true` and the isolated layer is built once for the whole nested block, so its tests
share one snapshot and one account.

## Use the test's account

[`DevnetTest.TestAccount`](../../../reference/vitest/DevnetTest.md#testaccount) is a viem `PrivateKeyAccount` of the
test's own. devnet funds it with 100 ether on every chain after the snapshot, without a transaction, so the
funding reverts with the test.

Change the amount, in wei, with `fund`:

```ts
// test/whale.test.ts
import { assert } from "@effect/vitest"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import { Effect } from "effect"
import { parseEther } from "viem"
import Local from "./devnet.ts"

DevnetTest.layer(Local, { isolate: true, fund: { native: parseEther("10000") } })("whale", (it) => {
  it.effect("starts with 10,000 ether", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Local, "l1")
      const account = yield* DevnetTest.TestAccount

      const balance = yield* l1.use((client) => client.getBalance({ address: account.address }))
      assert.strictEqual(balance, parseEther("10000"))
    }))
})
```

`TestAccount` exists only with `isolate: true` or inside `DevnetTest.isolated`. Yielding it in a shared block
is a type error, because the test's environment does not provide it. `DevnetTest.isolated(Local, { fund })`
takes the same `fund`.

## Moving chain time

`DevnetTest.layer` sets `excludeTestServices: true`, so `it.effect` runs without `TestClock`. Under `TestClock`,
a wait on a node would never end, because nothing moves the test clock forward.

Chain time is the **devnet clock**. Move it with [`ChainClock`](../../../reference/effect/ChainClock.md), and
provide `ChainClock.layerFollowChain` when the code under test reads `DateTime.now` or `Clock`:

```ts
// test/vesting.test.ts
import { assert } from "@effect/vitest"
import { ChainClock } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import { DateTime, Effect } from "effect"
import Local from "./devnet.ts"

DevnetTest.layer(Local, { isolate: true })("vesting", (it) => {
  it.effect("a year passes on chain", () =>
    Effect.gen(function*() {
      const start = yield* ChainClock.now(Local)
      const later = yield* ChainClock.advance(Local, "365 days")

      assert.strictEqual(later - start, 365n * 86_400n)
    }))

  it.layer(ChainClock.layerFollowChain(Local))((it) => {
    it.effect("DateTime.now reads chain time", () =>
      Effect.gen(function*() {
        const now = yield* DateTime.now
        const chain = yield* ChainClock.now(Local)

        assert.strictEqual(BigInt(DateTime.toEpochMillis(now)) / 1000n, chain)
      }))
  })
})
```

`ChainClock.advance` mines one block on every chain at the same timestamp, and the revert after the test sets
the clock back. `layerFollowChain` makes the Effect `Clock` read the latest block's timestamp, while sleeps stay
real.

| Clock                         | Moves when                     | Use it for                                        |
| ----------------------------- | ------------------------------ | ------------------------------------------------- |
| `TestClock`                   | `TestClock.adjust` is called   | Pure Effect code with no chain; excluded here     |
| `ChainClock`                  | `advance` or `warp` mines      | Anything a contract checks with `block.timestamp` |
| `ChainClock.layerFollowChain` | the chain's latest block moves | Off-chain code that must agree with the chain     |

See [The devnet clock](../../03_chains/06_the-devnet-clock/index.md) and [Move chain time](../../03_chains/07_move-chain-time/index.md).

## Give a block a devnet of its own

[`DevnetTest.file`](../../../reference/vitest/DevnetTest.md#file) is a private devnet, started from the slot's
baseline on new ports. Use it with `@effect/vitest`'s `layer` for tests that move time far ahead or otherwise
disturb a shared devnet:

```ts
// test/far-future.test.ts
import { assert, layer } from "@effect/vitest"
import { ChainClock } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import { Effect } from "effect"
import Local from "./devnet.ts"

layer(DevnetTest.file(Local), { excludeTestServices: true })("ten years later", (it) => {
  it.effect("warps the clock ten years ahead", () =>
    Effect.gen(function*() {
      const start = yield* ChainClock.now(Local)
      yield* ChainClock.advance(Local, "3650 days")

      assert.strictEqual(yield* ChainClock.now(Local), start + 3650n * 86_400n)
    }))
})
```

Pass `excludeTestServices: true` yourself here: `@effect/vitest`'s own `layer` does not set it.
`DevnetTest.isolated` works under `DevnetTest.file` too.

## Read the failure report

A failing `it.effect` under `DevnetTest.layer`, in nested `it.layer` blocks too, gets the same `devnet`
annotation as a Promise test: the decoded revert, the deepest reverting frame, the slot's log lines and the
JSON-RPC calls since the test began. See [Test with Vitest](../02_test-with-vitest/index.md#read-the-failure-report) for
what it holds.

A test that times out is interrupted, and Vitest takes no annotation for it. Its report is written to
`<logsDir>/reports/<file>/<test>.log` instead, and the path is printed.

`DevnetTest.layer(Local, { attachments: "never" })` turns it off. Outside `DevnetTest.layer`, wrap an effect
with [`DevnetTest.annotateOnFailure(Local, context)`](../../../reference/vitest/DevnetTest.md#annotateonfailure) to
annotate it by hand.

## Configuration options

`DevnetTest.layer(config, options)`:

| Option                | Default        | What it does                                                 |
| --------------------- | -------------- | ------------------------------------------------------------ |
| `isolate`             | `false`        | `true` reverts each test and gives it a funded `TestAccount` |
| `fund`                | 100 ether      | How `TestAccount` is funded, with `isolate: true`            |
| `excludeTestServices` | `true`         | `false` brings back `TestClock` and the other test services  |
| `timeout`             | `"60 seconds"` | How long building the layer may take                         |
| `attachments`         | `"on-failure"` | `"never"` turns failure reports off                          |
| `memoMap`             | none           | `@effect/vitest`'s memo map, to share layers between blocks  |

`DevnetTest.isolated(config, { fund })` takes `fund.native` and, on Tempo chains, `fund.feeToken`. With the
plugin's `isolation: "none"`, it reverts nothing: tests keep what earlier tests wrote, and each still gets its
own funded `TestAccount`. See [`devnet/vitest/DevnetTest`](../../../reference/vitest/DevnetTest.md) for every
export.

## Common errors

### A test hangs until its timeout

The block runs under `TestClock`: you set `excludeTestServices: false`, or used `@effect/vitest`'s `layer`
without it. A wait on a node never ends there. Remove the option, or pass `excludeTestServices: true`.

### `Unsupported`: `DevnetTest.isolated` on a devnet that `DevnetTest.attach` or `DevnetTest.file` did not build

The isolated layer sits over a devnet from `Devnet.layer`. Provide the devnet with `DevnetTest.layer` or
`DevnetTest.file` instead.

### `Unsupported`: concurrent tests on one devnet

Two isolated tests ran at once on one devnet, for example in a block with `concurrent: true`. Tests on one slot
run one at a time; see [Keep parallel tests reliable](../06_keep-parallel-tests-reliable/index.md). The plugin already sets
`sequence.concurrent` to `false` in its project, so only a block or test marked concurrent gets this.

### Tests share an account or see each other's writes

The block shares the devnet's state. Pass `isolate: true` to `DevnetTest.layer`, or `{ buildPerTest: true }` to
the `it.layer` around `DevnetTest.isolated`.

## Related guides

- [Keep parallel tests reliable](../06_keep-parallel-tests-reliable/index.md)
- [Assert on chain results](../../05_contracts/04_assert-on-chain-results/index.md)
- [Isolation and snapshots](../05_isolation-and-snapshots/index.md)
- [Errors](../../10_debugging/02_errors/index.md)
