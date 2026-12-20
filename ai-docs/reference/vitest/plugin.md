# devnet/vitest/plugin

The devnet Vite plugin for Vitest: one devnet per worker slot, started and prewarmed before any worker exists.

**Example** (A Vitest config)

```ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({ plugins: [devnet({ config: "./test/devnet.ts" })] })
```

```ts
import { … } from "devnet/vitest/plugin"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Models](#models)

## Constructors

### devnet

Since 0.0.1. Stability: unstable.

Adds devnet's global setup to Vitest (beside the user's) and hands it the options.

**Details**

The global setup imports `options.config`, starts `min(slots, maxWorkers)` devnets before any worker runs, lowers
`maxWorkers` to that count so every worker has a devnet, and gives workers their slot's manifest through
`inject("devnet:descriptor")`. It also sets `sequence.concurrent` to `false`, since tests on one slot run one at a
time. Nothing else in the user's config changes.

In a client environment (`jsdom`, `happy-dom`), Vite rewrites `new URL("…", import.meta.url)` into a served URL,
which breaks a declaration that reads its own files. The plugin keeps those URLs file URLs in every module the
declaration imports; other modules are transformed as before.

```ts
declare function devnet(options: DevnetPluginOptions): DevnetVitePlugin
```

## Models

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
  since slots start together and compete for the machine. On a timeout, the error names each slot still starting and
  the startup steps it waits on (`chain:l1`, `setup:l1`, `module:aa`).
- `attach`: The manifest of a running devnet (`devnet up` writes `.devnet/manifest.json`), resolved against the Vitest root.
  When set, no slot starts: the run uses that devnet, with one worker (`maxWorkers` becomes 1). The manifest must
  exist and come from the same declaration as `config`. Each test still runs between a snapshot and a revert, done
  by the worker on the chains only: what the devnet's process keeps in memory (a dev bundler's mempool, paymaster
  policies, Tempo sponsors) is not reverted. `slots`, `budget`, `reuse` and `startupTimeout` do not apply.

### DevnetVitePlugin

Since 0.0.1. Stability: unstable.

The plugin `devnet` returns: a Vite plugin whose `config` hook adds devnet's global setup, and whose `transform`
keeps the file URLs of the declaration's modules in client environments.

```ts
interface DevnetVitePlugin extends Pick<Plugin, "configureServer" | "transform" | "applyToEnvironment"> {
  readonly name: "devnet"
  config(): { readonly test: Readonly<Record<string, unknown>> }
}
```
