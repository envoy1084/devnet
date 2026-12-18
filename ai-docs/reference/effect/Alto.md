# devnet/effect/Alto

Pimlico's Alto as the `aa` module's bundler (`Bundler.alto(options)`): the user's `@pimlico/alto` 0.0.21, started
next to the chain and patched in memory for anvil.

**Details**

devnet starts Alto with `node --import <devnet's hooks> alto.js`, so its files are patched as they load and nothing
in `node_modules` changes: safe mode works on anvil's JS tracer, validation reads chain time instead of the wall
clock, the server binds `127.0.0.1` on a free port, and `debug_bundler_clearState` also forgets receipts. Every
patched file is checked against a pinned hash before Alto starts (`PatchFailed` otherwise). Keys go in a config file
readable by the user only, never on the command line.

```ts
import { Alto } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Models](#models)

## Constructors

### config

Since 0.0.1. Stability: unstable.

Alto's configuration file, by CLI option name: port 0, debug endpoints on, safe mode and manual bundling unless the
options say otherwise, then `extraConfig`.

```ts
declare function config(input: ConfigInput): Readonly<Record<string, string | number | boolean>>
```

**Example** (The configuration of one chain)

```ts
import { Alto } from "devnet/effect"

const config = Alto.config({
  rpcUrl: "http://127.0.0.1:8545",
  entryPoints: ["0x0000000071727De22E5E9d8BAf0edAc6f37da032"],
  executorKeys: ["0x01", "0x02", "0x03"],
  utilityKey: "0x04",
  chainType: "default",
  options: {}
})
config["bundle-mode"] // => "manual"
config["safe-mode"] // => true
```

## Models

### ConfigInput

Since 0.0.1. Stability: unstable.

What `config` builds Alto's configuration from.

```ts
interface ConfigInput {
  readonly rpcUrl: string
  readonly entryPoints: ReadonlyArray<string>
  readonly executorKeys: ReadonlyArray<string>
  readonly utilityKey: string
  readonly chainType: "default" | "op-stack"
  readonly options: Options
}
```

### Options

Since 0.0.1. Stability: unstable.

How Alto runs.

```ts
interface Options {
  readonly version?: "0.0.21" | undefined
  readonly safeMode?: boolean | undefined
  readonly bundling?: "manual" | "auto" | undefined
  readonly executors?: number | undefined
  readonly timeSource?: "chain" | "wall" | undefined
  readonly onRevert?: "reset" | "restart" | undefined
  readonly logLevel?: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | undefined
  readonly extraConfig?: Readonly<Record<string, string | number | boolean>> | undefined
}
```

**Members**

- `version`: The only supported version in this release.
- `safeMode`: ERC-7562 validation with Alto's tracer (`true` by default; anvil 1.10's JS tracer runs it).
- `bundling`: `"manual"` (default): operations wait for `flush`. `"auto"`: Alto bundles on its own interval.
- `executors`: How many executor keys Alto sends bundles from; 3 by default and at least 3.
- `timeSource`: `"chain"` (default): validity windows are checked against the latest block's time, which `clock` moves.
- `onRevert`: After the devnet reverts: `"reset"` (default) clears Alto's state in place; `"restart"` starts a new Alto.
- `extraConfig`: Extra Alto options, by CLI name, merged last.
