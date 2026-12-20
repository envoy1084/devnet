# devnet/vitest

Testing with Vitest: the explicit global setup, the fixtures and the descriptor workers receive.

```ts
import { … } from "devnet/vitest"
```

Since 0.0.1. Stability: unstable.

[API reference](README.md) · [Guides](../README.md) · [Constructors](#constructors) · [Hooks](#hooks) · [Models](#models)

## Constructors

### devnetTest

Since 0.0.1. Stability: unstable.

Vitest's `test` with devnet fixtures, typed from the declaration.

**Details**

With the plugin, each worker attaches to its slot's devnet; without it, each worker starts a devnet of its own.
Every test runs between a snapshot and a revert of every chain and participant (bundler mempools, paymaster
policies, Tempo sponsors, modules), so tests never see each other's writes. Tests on one slot run one at a time: a
concurrent test fails at once with `Unsupported`. `account` is a fresh key per test (and per repeat and retry),
funded without a transaction on every chain. The handle's calls are bound to the test's `signal`: when Vitest
aborts the test (a timeout), a pending call rejects with the test's abort reason.

```ts
declare function devnetTest<const D extends Devnet.Devnet.Any>(
  config: D,
  options?: DevnetTestOptions
): [Extract<Devnet.Devnet.ChainName<D>, ContextKey>] extends [never] ? DevnetTestAPI<D>
  : DevnetTypeError<
    `devnet: chain "${Extract<
      Devnet.Devnet.ChainName<D>,
      ContextKey
    >}" is also a key of Vitest's test context; rename the chain`
  >
```

**Example** (A test file)

```ts
import { devnetTest } from "devnet/vitest"
import Local from "./devnet.ts"

const test = devnetTest(Local)

test("sends", async ({ l1, account }) => {
  await l1.send({ account, to: "0x…", value: 1n })
})
```

## Hooks

### setupDevnet

Since 0.0.1. Stability: unstable.

A global setup for a declaration, for configs that list their global setup files instead of using the plugin.

```ts
declare function setupDevnet(
  config: Devnet.Devnet.Any,
  options?: Omit<DevnetPluginOptions, "config" | "export">
): (project: TestProject) => Promise<() => Promise<void>>
```

**Example** (`test/globalSetup.ts`)

```ts
import { setupDevnet } from "devnet/vitest"
import config from "./devnet.ts"

export const setup = setupDevnet(config)
```

## Models

### ChainFixtures

Since 0.0.1. Stability: unstable.

One fixture per chain of the declaration (`app` for `devnet.app`), except chains named like a test context key.

```ts
type ChainFixtures<D> = {
  readonly [K in Devnet.Devnet.ChainName<D> as K extends ContextKey ? never : K]: DevnetHandle<D>[K]
}
```

### Descriptor

Since 0.0.1. Stability: unstable.

What devnet's global setup gives each worker.

```ts
type Descriptor = typeof Descriptor.Type
```

Re-exported from [`devnet/vitest/descriptor`](vitest/descriptor.md#descriptor).

### DevnetFixtures

Since 0.0.1. Stability: unstable.

The fixtures of `devnetTest`: the devnet handle, a funded account of the test's own, and each chain.

```ts
type DevnetFixtures<D> =
  & { readonly devnet: DevnetHandle<D>; readonly account: PrivateKeyAccount }
  & ChainFixtures<D>
```

### DevnetPluginOptions

Since 0.0.1. Stability: unstable.

The options of the plugin and of `setupDevnet`.

```ts
interface DevnetPluginOptions {
  readonly config: string
  readonly export?: string | undefined
  readonly slots?: number | "auto" | undefined
  readonly budget?: { readonly cores?: number | undefined; readonly reserve?: number | undefined } | undefined
  readonly isolation?: "snapshot" | "none" | undefined
  readonly reuse?: boolean | undefined
  readonly attachments?: "on-failure" | "always" | "never" | undefined
  readonly logsDir?: string | undefined
  readonly startupTimeout?: number | undefined
  readonly attach?: string | undefined
}
```

Re-exported from [`devnet/vitest/plugin`](vitest/plugin.md#devnetpluginoptions).

**Members**

- `config`: The module that exports the declaration, resolved against the Vitest root.
- `export`: The export of that module holding the declaration; `"default"` by default.
- `slots`: How many devnets to start; the worker budget by default (`"auto"`).
- `budget`: How the worker budget is sized: the cores to count (all) and the cores kept for the main process (1).
- `isolation`: `"snapshot"` (default) reverts every chain after each test; `"none"` keeps what a test wrote. `devnetTest` and
  `DevnetTest.isolated` both follow it.
- `reuse`: In watch mode, revert slots to their baseline on a rerun instead of restarting them (default `true`).
- `attachments`: When failing tests get the devnet report: `"on-failure"` (default), `"always"` or `"never"`.
- `logsDir`: Where slot log files and failure reports go; `<root>/.devnet/vitest` by default. Slot logs are deleted after a run
  whose tests all passed, and kept otherwise.
- `startupTimeout`: How long all slots may take to start, in milliseconds: by default 60 000 plus 15 000 for each slot after the first,
  since those start together and compete for the machine. On a timeout, the error names each slot still starting and
  the startup steps it waits on (`chain:l1`, `setup:l1`, `module:aa`).
- `attach`: The manifest of a running devnet (`devnet up` writes `.devnet/manifest.json`), resolved against the Vitest root.
  When set, no slot starts: the run uses that devnet, with one worker (`maxWorkers` becomes 1). The manifest must
  exist and come from the same declaration as `config`. Each test still runs between a snapshot and a revert, done
  by the worker on the chains only: what the devnet's process keeps in memory (a dev bundler's mempool, paymaster
  policies, Tempo sponsors) is not reverted. `slots`, `budget`, `reuse` and `startupTimeout` do not apply.

### DevnetTestAPI

Since 0.0.1. Stability: unstable.

The test function `devnetTest` returns, with `isolated()` for files that need a devnet of their own.

```ts
type DevnetTestAPI<D> = TestAPI<DevnetFixtures<D>> & {
  readonly isolated: () => TestAPI<DevnetFixtures<D>>
}
```

**Members**

- `isolated`: A test function whose file gets a private devnet, started from the slot's baseline and stopped after the file.

### DevnetTestOptions

Since 0.0.1. Stability: unstable.

The options of `devnetTest`.

```ts
interface DevnetTestOptions {
  readonly isolation?: "snapshot" | "none" | undefined
  readonly attachments?: "on-failure" | "always" | "never" | undefined
  readonly fund?: { readonly native?: bigint | undefined; readonly feeToken?: bigint | undefined } | undefined
}
```

**Members**

- `isolation`: `"snapshot"` reverts every chain and participant after each test (the plugin's setting, else the default).
- `attachments`: When failing tests get the devnet report (the plugin's setting, else `"on-failure"`).
- `fund`: How each test's account is funded: ether (100 by default) and, on Tempo chains, the fee token.
