# Writing integration tests with Vitest

Use the Vitest plugin to start a devnet for each worker. Import the same declaration in the test and pass it to
`devnetTest` to get fixtures typed from your chains and modules.

Put the plugin in the Vitest project that runs the integration tests. Other projects in the workspace can keep
their existing setup.

## Before you start

- Vitest 5.1 or later: `pnpm add -D vitest`.
- A **declaration** in a file of its own, which the plugin imports by path.

[examples/vitest](https://github.com/envoy1084/devnet/tree/main/examples/vitest) runs this setup end to end.

## Declare the devnet in its own file

The example includes a token so the failure report can decode a token call by name. Omit that module if the
suite only needs a chain.

```ts
// test/devnet.ts
import { defineDevnet, ethereum } from "devnet"
import { tokens } from "devnet/modules/tokens"

export default defineDevnet({
  chains: { l1: ethereum() },
  modules: [tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } })]
})
```

## Add the plugin

Add [`devnet`](../../../reference/vitest/plugin.md#devnet) from `devnet/vitest/plugin` to your Vitest config, and
point `config` at the declaration's module:

```ts
// vitest.config.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [devnet({ config: "./test/devnet.ts" })],
  test: { include: ["test/**/*.test.ts"] }
})
```

The plugin adds a global setup that starts the devnets in the main process before any worker exists. Workers
attach to a running devnet and start nothing. `config` resolves against the Vitest root; `export` names another
export than `default`.

Add `.devnet/` to your `.gitignore`. The plugin writes slot logs and failure reports to `.devnet/vitest`, and
setup modules cache their state in `.devnet/cache`.

## Write a test with the fixtures

[`devnetTest`](../../../reference/vitest.md#devnettest) returns Vitest's `test` with devnet's fixtures, typed from the
declaration:

```ts
// test/treasury.test.ts
import { devnetTest } from "devnet/vitest"
import { parseEther } from "viem"
import { expect } from "vitest"
import Local from "./devnet.ts"

const test = devnetTest(Local)
const treasury = "0x000000000000000000000000000000000000dEaD"

test("pays the treasury", async ({ l1, account }) => {
  await l1.send({ account, to: treasury, value: parseEther("1") })

  expect(await l1.client.getBalance({ address: treasury })).toBe(parseEther("1"))
})

test("starts from the baseline", async ({ l1 }) => {
  expect(await l1.client.getBalance({ address: treasury })).toBe(0n)
})
```

```sh
pnpm vitest run --reporter=verbose
```

Both tests read the same treasury address. The fixture reverts the first test's payment before the next test
runs, so you can run the tests in either order.

| Fixture   | What it is                                                                                   |
| --------- | -------------------------------------------------------------------------------------------- |
| `devnet`  | The devnet's **handle**: `devnet.clock`, `devnet.accounts`, `snapshot`, `revert`, `reset`    |
| `account` | A viem `PrivateKeyAccount` of the test's own, funded with 100 ether on every chain           |
| `l1`, …   | One fixture per chain, the same object as `devnet.l1`: `client`, `send`, `deploy`, `fund`, … |

Destructure the fixtures you use in the test's first parameter, as in `async ({ l1, account }) =>`. Vitest reads
fixture names from that pattern and fails with `FixtureParseError` when the parameter is not destructured.

A chain named like a key of Vitest's test context (`task`, `signal`, `expect`, `skip`, `annotate`, …) or like a
devnet fixture (`devnet`, `account`) gets no fixture. `devnetTest` on such a declaration is a type error that
names the chain and says to rename it.

## Understand slots and the worker budget

A **slot** is one devnet a Vitest worker attaches to. The plugin starts `min(slots, maxWorkers)` slots and
lowers `maxWorkers` to the same number, so every worker has one.

`slots` defaults to the worker budget, the number of slots the machine's cores carry:

```text
slots = min(cores, floor((cores - reserve) / (0.5 + 0.25 per local chain + 0.5 per forked chain)))
```

`reserve` is 1 core by default. On a 4-core CI runner, a two-chain declaration gets `floor(3 / 1)`, that is 3
slots. A slot costs little because its worker and its anvils mostly wait on each other's requests. Vitest still
caps the run at its own `maxWorkers`. Pass `budget: { cores, reserve }` to change the inputs, or `slots: 2` to
fix the number.

Parallelism comes from slots, never from tests sharing a slot. Tests on one slot run one at a time, so the
plugin sets `sequence.concurrent` to `false` in its project, even when a shared config turns it on. A test
marked `test.concurrent` still fails. See [Keep parallel tests reliable](../06_keep-parallel-tests-reliable/index.md) for
why.

## Isolate each test

Every test runs between a **snapshot** and a revert of the whole slot: its chains, bundler mempools, paymaster
policies, Tempo sponsors and module state. The main process owns the slot and does both over a local control
channel, so the revert covers what lives there too.

Inside a test, `devnet.isolate()`, `snapshot()`, `revert()` and `reset()` work the same way through that
channel. A test that calls `reset()` drops the outer snapshot, so its revert resets to the **baseline** again.

To keep what tests write, turn **isolation** off for the run (the plugin's `isolation: "none"`, which
`DevnetTest.isolated` follows too) or for one test function:

```ts
// test/sequence.test.ts
import { devnetTest } from "devnet/vitest"
import { expect } from "vitest"
import Local from "./devnet.ts"

const test = devnetTest(Local, { isolation: "none" })
const holder = "0x00000000000000000000000000000000000016a2"

test("writes a balance", async ({ l1 }) => {
  await l1.setBalance({ address: holder, value: 7n })
})

test("sees it in the next test", async ({ l1 }) => {
  expect(await l1.client.getBalance({ address: holder })).toBe(7n)
})
```

Without isolation the order of tests matters, so the run is only as reliable as that order. See [Isolation and snapshots](../05_isolation-and-snapshots/index.md) for what a revert restores.

## Give each test its own account

`account` is a fresh key for each test, each repeat and each retry. devnet funds it by setting its balance,
without a transaction or a block, after the test's snapshot, so the funding is reverted with the test.

Change the amount with `fund`, in wei:

```ts
// test/whale.test.ts
import { devnetTest } from "devnet/vitest"
import { parseEther } from "viem"
import { expect } from "vitest"
import Local from "./devnet.ts"

const test = devnetTest(Local, { fund: { native: parseEther("10000") } })

test("starts with 10,000 ether", async ({ l1, account }) => {
  expect(await l1.client.getBalance({ address: account.address })).toBe(parseEther("10000"))
})
```

On a Tempo chain, `fund.feeToken` sets the fee-token balance. See [Accounts and funding](../../04_accounts/01_accounts-and-funding/index.md).

## Give a file a devnet of its own

`test.isolated()` returns a test function whose file gets a private devnet, started from the slot's baseline on
new ports and stopped after the file:

```ts
// test/far-future.test.ts
import { devnetTest } from "devnet/vitest"
import { expect } from "vitest"
import Local from "./devnet.ts"

const test = devnetTest(Local).isolated()

test("moves a year ahead", async ({ devnet }) => {
  const before = await devnet.clock.now()
  await devnet.clock.advance("365 days")

  expect(await devnet.clock.now()).toBe(before + 365n * 86_400n)
})
```

Use it for files that move time far ahead, reorganise blocks or otherwise disturb a shared devnet. It costs a
devnet start per file, so keep the rest of the suite on slots.

## Read the failure report

A failing test gets a `devnet` annotation. It holds the decoded revert, the deepest reverting frame of the
trace, the slot's log lines and the JSON-RPC calls since the test began:

```ts
// test/payout.test.ts
import { mockErc20Abi } from "devnet/modules/tokens"
import { devnetTest } from "devnet/vitest"
import { parseUnits } from "viem"
import Local from "./devnet.ts"

const test = devnetTest(Local)
const treasury = "0x000000000000000000000000000000000000dEaD"

test("pays out more USDC than the account holds", async ({ l1, account }) => {
  await l1.client.writeContract({
    account,
    address: l1.tokens.USDC.address,
    abi: mockErc20Abi,
    functionName: "transfer",
    args: [treasury, parseUnits("25", 6)]
  })
})
```

Output (Vitest's own error first, then the annotation; log lines shortened):

```text
 FAIL  test/payout.test.ts > pays out more USDC than the account holds
ContractFunctionExecutionError: The contract function "transfer" reverted.

Error: InsufficientBalance()

 ❯ devnet
   ↳ devnet report

revert (l1): USDC.InsufficientBalance()

trace (deepest reverting frame):
[23949] USDC::transfer(0x000000000000000000000000000000000000dEaD, 25000000)
└─ ← [Revert] InsufficientBalance()

logs since the test began:
[l1/anvil] evm_snapshot
[l1/anvil] anvil_setBalance
[l1/anvil] eth_fillTransaction
[l1/anvil] RPC request failed method="eth_fillTransaction" … error=Execution error: execution reverted: custom error 0xf4d678b8
[l1/anvil] debug_traceCall

rpc (l1):
anvil_setBalance ["0xB544E7bc80a5F9F0516eEB65c2305A31fD0ef7e1","0x56bc75e2d63100000"] → ok 1.2 ms
eth_fillTransaction [{"data":"0xa9059cbb…","from":"0xB544E7bc80a5F9F0516eEB65c2305A31fD0ef7e1","to":"0x0eb7915C99D8CC98a4c190eE9e181DF8a6fC3cff"}] → error (RPC Request failed.) 1.5 ms
debug_traceCall [{"data":"0xa9059cbb…"},"latest",{"tracer":"callTracer","tracerConfig":{"withLog":true}}] → ok 0.7 ms
```

The revert is decoded with the chain's labels, so the mock token shows as `USDC`. Remote URLs in the report are
reduced to their host. Each part is bounded: 80 trace lines, the last 200 log lines of each process (so anvil's
request lines leave a bundler's in) and 50 calls per chain.

A test that times out, or fails outside its body (in a `beforeEach` hook or a fixture), cannot be annotated:
Vitest takes no annotation once it failed the test. Its report is written to
`<logsDir>/reports/<file>/<test>.log`, and the path is printed:

```text
devnet: the report of "test/conc.test.ts > reads the block number" is in /Users/you/app/.devnet/vitest/reports/test_conc.test.ts/test_conc.test.ts_reads_the_block_number.log
```

A run with a failed test, or an unhandled error, keeps the slot logs whole in `<logsDir>/<session>/` and prints
where. A run whose tests all passed deletes them.

```text
devnet: the run did not pass; its slot logs are in /Users/you/app/.devnet/vitest/1235a2c0-309c-49bb-877e-d2103def5134
```

`attachments: "always"` annotates passing tests too, and `"never"` turns reports off. See [Debug reverts and traces](../../05_contracts/05_debug-reverts-and-traces/index.md) to read traces outside tests.

## Run tests in jsdom

A project with `environment: "jsdom"` or `"happy-dom"` transforms modules for the browser. There, Vite and
Vitest rewrite `new URL("./file", import.meta.url)` into a served URL (`http://localhost:3000/file`), so a
declaration that reads its own files fails with `The URL must be of scheme file`. The plugin keeps those URLs
file URLs in the declaration and every module it imports. The test's own modules are transformed for the browser
as before.

`setupDevnet` has no such transform. With it, or when another browser transform breaks the declaration, run the
project in jsdom with the server transform instead:

```ts
// test/jsdomServer.ts
import type { Environment } from "vitest/runtime"
import { builtinEnvironments } from "vitest/runtime"

export default { ...builtinEnvironments.jsdom, name: "jsdom", viteEnvironment: "ssr" } satisfies Environment
```

```ts
// vitest.jsdom.config.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [devnet({ config: "./test/devnet.ts" })],
  test: { environment: "./test/jsdomServer.ts" }
})
```

Every module of the project then gets the server transform, the test's own too, so `new URL(…, import.meta.url)`
stays a file URL everywhere.

## Use watch mode

`vitest` without `run` keeps the slots between reruns. A rerun reverts every slot to its baseline instead of
restarting it. With the plugin, a rerun after the declaration changed rebuilds the slots from the new
declaration.

`reuse: false` restarts the slots on every rerun.

## Attach to `devnet up` instead

To run the suite against a devnet that `devnet up` already runs, pass the manifest it writes:

```ts
// vitest.attached.config.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [devnet({ config: "./test/devnet.ts", attach: ".devnet/manifest.json" })]
})
```

No slot starts, and the run uses one worker. Each test is still isolated, but by the worker on the chains only:
what the `devnet up` process keeps in memory (a dev bundler's mempool, paymaster policies, Tempo sponsors) is
not reverted. See [Run a devnet for your app](../../09_running/01_run-a-devnet-for-your-app/index.md).

## List the global setup yourself

A config that lists its global setup files can use [`setupDevnet`](../../../reference/vitest.md#setupdevnet)
instead of the plugin. It takes the declaration itself and the same options, except `config` and `export`:

```ts
// test/globalSetup.ts
import { setupDevnet } from "devnet/vitest"
import Local from "./devnet.ts"

export const setup = setupDevnet(Local, { slots: 2 })
```

```ts
// vitest.setup.config.ts
import { defineConfig } from "vitest/config"

export default defineConfig({ test: { globalSetup: ["./test/globalSetup.ts"] } })
```

Without the plugin or `setupDevnet`, each worker starts a devnet of its own when its first test runs. That
works, but every worker pays the startup, and failure reports have no slot logs.

## Configuration options

The plugin's main options. See [`DevnetPluginOptions`](../../../reference/vitest/plugin.md#devnetpluginoptions) for
all of them.

| Option           | Default          | What it does                                                      |
| ---------------- | ---------------- | ----------------------------------------------------------------- |
| `config`         | (required)       | The module that exports the declaration, from the Vitest root     |
| `export`         | `"default"`      | The export that holds the declaration                             |
| `slots`          | `"auto"`         | How many devnets to start; `"auto"` is the worker budget          |
| `budget`         | `{ reserve: 1 }` | The cores to count (all) and the cores kept for the main process  |
| `isolation`      | `"snapshot"`     | `"none"` keeps what tests write                                   |
| `attachments`    | `"on-failure"`   | `"always"` or `"never"`                                           |
| `reuse`          | `true`           | In watch mode, revert slots on a rerun instead of restarting them |
| `logsDir`        | `.devnet/vitest` | Where slot logs and failure reports go                            |
| `startupTimeout` | see below        | Milliseconds all slots may take to start                          |
| `attach`         | none             | The manifest of a running devnet; no slot starts                  |

`startupTimeout` is 60 000 ms plus 15 000 ms for each slot after the first by default, since those slots start
together and compete for the machine. Set it to fix the limit.

`devnetTest(config, options)` takes `isolation` and `attachments`, which override the plugin's, and `fund`. See
[`DevnetTestOptions`](../../../reference/vitest.md#devnettestoptions).

## Common errors

### `Unsupported`: concurrent tests on one devnet

The test is marked `test.concurrent`, or runs while another test holds the slot. Tests on one slot run one at a
time; remove `test.concurrent` and get parallelism from slots.

### `Unsupported`: a worker with `VITEST_POOL_ID` n

The run has more workers than slots, usually because a second Vitest project shares the global setup. Give each
project its own plugin, or raise `slots`.

### The global setup could not start n slot(s)

Starting the slots failed or took longer than `startupTimeout`. The message carries the cause, such as
`BinaryNotFound` when anvil is missing; run `devnet doctor` (see [Check your machine](../../10_debugging/01_check-your-machine/index.md)). When a process crashed during startup, such as a bundler, the
message ends with its last output and the folder of the slot logs, which keep the same text:

```text
devnet: the global setup could not start 2 slot(s): module "aa" failed during start
  caused by: alto (pid 81234) exited with code 1 during startup
  last output of alto:
    FastifyError: logger options only accepts a configuration object.
  slot logs: .devnet/vitest/<session>/0
```

When the start took longer than `startupTimeout`, the message names each slot still starting and the startup
steps it waits on: a chain (`chain:l1`), its setup modules (`setup:l1`) or a process module (`module:aa`). Slots
after the first wait for it, so the module cache it writes serves them:

```text
devnet: the global setup could not start 4 slot(s): the devnet slots did not start within 105000 ms
  slot 1: waiting on setup:l1
  slot 2: not begun, waits for slot 1
  slot 3: not begun, waits for slot 1
  slot 4: not begun, waits for slot 1
  slot logs: .devnet/vitest/<session>/0
```

A machine under load starts slots more slowly. Lower `slots`, or raise `startupTimeout`.

### `The URL must be of scheme file` in a jsdom project

A module that the declaration imports reads a file by `new URL("…", import.meta.url)`, and the browser transform
rewrote that URL. Use the plugin, which keeps those URLs, or the server transform from
[Run tests in jsdom](#run-tests-in-jsdom).

### Console output of passing tests is missing

Vitest hides it, not the plugin. When Vitest runs under a coding agent (it checks variables such as `CLAUDECODE`,
`CODEX_SANDBOX` or `AI_AGENT`), it picks its `minimal` reporter, which prints the logs of failing tests only.
Pass `--silent=false` or `--reporter=default`, or set `test: { silent: false }` in the config.

### `FixtureParseError`

The test function takes `context` instead of a destructuring pattern. Write `async ({ l1, account }) =>`.

More symptoms, such as several projects starting their own slots, are in [Keep parallel tests reliable](../06_keep-parallel-tests-reliable/index.md#common-errors).

## Related guides

- [Test with @effect/vitest](../03_test-with-effect-vitest/index.md)
- [Keep parallel tests reliable](../06_keep-parallel-tests-reliable/index.md)
- [Assert on chain results](../../05_contracts/04_assert-on-chain-results/index.md)
- [Move chain time](../../03_chains/07_move-chain-time/index.md)
