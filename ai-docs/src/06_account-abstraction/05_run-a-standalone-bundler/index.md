# Keeping a bundler in sync with Anvil

If your test harness already starts Anvil and deploys the EntryPoint, you can run the dev bundler against its
RPC URL. The harness then owns both lifetimes.

A snapshot taken directly on Anvil only includes chain state. Save the bundler state at the same point so that a
queued operation cannot carry over to the next test.

## Before you start

- An anvil with one or more EntryPoints (v0.6 to v0.9) at their canonical addresses. The `aa` module installs them;
  `aa({ chains: ["l1"], bundler: "none" })` installs them without starting a bundler.
- Node 22.19 or later, and anvil 1.10.1 for a devnet.

Under the `aa` module you rarely need this page: `devnet.l1.aa.bundler` is the same dev bundler, already joined
to the devnet's snapshots. See [Send user operations](../01_send-user-operations/index.md).

## Start a bundler from TypeScript

Keep the instance returned by `createDevBundler` in the scope that owns your node. Dispose of the bundler before
stopping the RPC server it uses.

[`createDevBundler`](../../../reference/bundler.md#createdevbundler) from `devnet/bundler` starts a bundler on a chain,
given a devnet chain or an anvil's URL:

```ts
// test/bundler.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { createDevBundler } from "devnet/bundler"
import { aa } from "devnet/modules/aa"
import { createBundlerClient } from "viem/account-abstraction"

await using devnet = await createDevnet(
  defineDevnet({ chains: { l1: ethereum() }, modules: [aa({ chains: ["l1"], bundler: "none", paymaster: false })] })
)
await using bundler = await createDevBundler({ rpc: devnet.l1, bundling: "manual" })

const owner = await devnet.accounts.derive("bundler: owner", { fund: false })
const account = await devnet.l1.aa.accounts.simple({ owner })
await devnet.l1.setBalance({ address: account.address, value: 10n ** 18n })

const bundlerClient = createBundlerClient({ client: devnet.l1.client, account, transport: bundler.transport })
const hash = await bundlerClient.sendUserOperation({
  calls: [{ to: "0x000000000000000000000000000000000000dEaD" }]
})

const queued = await bundler.dumpMempool()
const bundles = await bundler.flush()
const receipt = await bundlerClient.getUserOperationReceipt({ hash })

bundler.entryPoints.map((entryPoint) => entryPoint.version) // => ["0.6", "0.7", "0.8", "0.9"]
queued.length // => 1
bundles.length // => 1, the bundle transaction hashes
receipt.success // => true
```

The bundler serves every EntryPoint version that has code on the chain, unless `entryPoints` lists fewer.
`transport` answers in process; `bundler.url` serves the same JSON-RPC over HTTP on `127.0.0.1` and a free port,
with `GET /health` for readiness checks. Leaving the `await using` block stops it.

The handle also has `request` for any bundler method, `setBundling`, `validate`, `reputation` and `clear`. See
[`DevBundlerHandle`](../../../reference/bundler.md#devbundlerhandle).

## Keep the mempool in step with reverts

A standalone bundler belongs to no devnet, so a revert rewinds the chain but not the mempool. Call `clear()`
after each revert you make, or the bundler keeps operations and statuses the chain no longer has:

```ts
// test/revert.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { createDevBundler } from "devnet/bundler"
import { aa } from "devnet/modules/aa"
import { createBundlerClient } from "viem/account-abstraction"

await using devnet = await createDevnet(
  defineDevnet({ chains: { l1: ethereum() }, modules: [aa({ chains: ["l1"], bundler: "none", paymaster: false })] })
)
await using bundler = await createDevBundler({ rpc: devnet.l1, bundling: "manual" })

const owner = await devnet.accounts.derive("revert: owner", { fund: false })
const account = await devnet.l1.aa.accounts.simple({ owner })
await devnet.l1.setBalance({ address: account.address, value: 10n ** 18n })
const bundlerClient = createBundlerClient({ client: devnet.l1.client, account, transport: bundler.transport })

const snapshot = await devnet.snapshot()
await bundlerClient.sendUserOperation({ calls: [{ to: "0x000000000000000000000000000000000000dEaD" }] })
await devnet.revert(snapshot)

const afterRevert = await bundler.dumpMempool()
await bundler.clear()
const afterClear = await bundler.dumpMempool()

afterRevert.length // => 1, an operation built on state the chain no longer has
afterClear.length // => 0
```

Under the `aa` module, and in Effect when you register its participant, the mempool reverts with the chains and
`clear()` is never needed.

## Using Effect

[`DevBundler.make`](../../../reference/effect/DevBundler.md#make) is scoped: the bundler stops when the scope closes.
Register its `participant` with the devnet's isolation registry, and every snapshot and revert of the devnet
covers its mempool:

```ts
// test/bundler-effect.ts
import { DevBundler, Devnet, Isolation } from "devnet/effect"
import { Effect } from "effect"

import { Local } from "./devnet.ts"

export const bundlerForL1 = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  const bundler = yield* DevBundler.make({ rpc: l1, bundling: "manual", http: false })
  const registry = yield* Isolation.registry(Local)
  yield* registry.register(bundler.participant)
  return bundler
})
```

```ts
// test/devnet.ts
import { defineDevnet, ethereum } from "devnet"
import { aa } from "devnet/modules/aa"

export const Local = defineDevnet({
  chains: { l1: ethereum() },
  modules: [aa({ chains: ["l1"], bundler: "none", paymaster: false })]
})
```

`DevBundler.layer(options)` provides the bundler as a service. `DevBundler.routes(bundler, { path })` mounts its
JSON-RPC on another `HttpRouter`, next to your own routes.

## Run a bundler from the command line

`devnet bundler` runs a bundler until Ctrl-C. Point the dev bundler at an anvil:

```sh
pnpm exec devnet bundler --rpc http://127.0.0.1:8545
```

```text
dev bundler  http://127.0.0.1:52114
  EntryPoint 0.6  0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789
  EntryPoint 0.7  0x0000000071727De22E5E9d8BAf0edAc6f37da032
  EntryPoint 0.8  0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108
  EntryPoint 0.9  0x433709009B8330FDa32311DF1C2AFA402eD8D009

Press Ctrl-C to stop.
```

Point a wallet, an app or a script at the URL it prints. Pass `--port 4337` for a fixed port.

Alto and Rundler run against a chain of a devnet that `devnet up` started. The command attaches to it through
the config and the manifest, and needs the `aa` module on the chain. Run each command in its own terminal:

```sh
pnpm exec devnet up
pnpm exec devnet bundler --backend alto --chain l1
```

| Flag             | Default                 | Meaning                                                                |
| ---------------- | ----------------------- | ---------------------------------------------------------------------- |
| `--backend`      | `dev`                   | `dev` runs against `--rpc`; `alto` and `rundler` attach to `devnet up` |
| `--rpc`          | required for `dev`      | The anvil's URL                                                        |
| `--config`       | `./devnet.config.ts`    | The running devnet's config module (`alto`, `rundler`)                 |
| `--export`       | `default`               | The config module's export that holds the declaration                  |
| `--manifest`     | `.devnet/manifest.json` | The running devnet's manifest (`alto`, `rundler`)                      |
| `--chain`        | the first chain         | The devnet chain to bundle for (`alto`, `rundler`)                     |
| `--entry-points` | every deployed one      | EntryPoint versions, such as `0.7,0.8`                                 |
| `--mode`         | `immediate`             | `immediate`, `auto` or `manual` (dev bundler)                          |
| `--validation`   | `entrypoint`            | `entrypoint`, `full` or `off` (dev bundler)                            |
| `--host`         | `127.0.0.1`             | The dev bundler's host                                                 |
| `--port`         | `0`, a free port        | The dev bundler's port                                                 |
| `--json`         | off                     | Prints the backend, URL and EntryPoints as JSON                        |

See [Run a devnet for your app](../../09_running/01_run-a-devnet-for-your-app/index.md) for `devnet up`.

## Configuration options

| Option        | Default        | Meaning                                                            |
| ------------- | -------------- | ------------------------------------------------------------------ |
| `rpc`         | required       | A devnet chain (anything with `rpcUrl`) or an anvil's URL          |
| `entryPoints` | `"detect"`     | The versions to serve; `"detect"` serves every version with code   |
| `bundling`    | `"immediate"`  | `"immediate"`, `"auto"` or `"manual"`                              |
| `validation`  | `"entrypoint"` | `"entrypoint"`, `"full"` (ERC-7562) or `"off"`                     |
| `http`        | a free port    | `{ port, host }`, or `false` for the in-process `transport` only   |
| `executors`   | 1              | Executor keys per EntryPoint version, funded without a transaction |
| `gas.margin`  | 0.1            | Added to measured gas limits                                       |

The rest, such as `mempool`, `maxBundleSize` and `compliance`, is in
[`DevBundler.Options`](../../../reference/effect/DevBundler.md#options).

## Common errors

### The bundler serves no EntryPoint

With `entryPoints: "detect"`, a chain without EntryPoints gives a bundler with an empty `entryPoints` list,
which refuses every operation. Install the EntryPoints with the `aa` module first.

### `UserOperationFailed` with `-32602`: `EntryPoint 0.7 is not deployed on this chain`

`entryPoints` lists a version the chain does not have. Remove it, or deploy that EntryPoint.

### `PortUnavailable`

The port in `http: { port }` or `--port` is taken. Pass another, or `0` for a free one.

### `Unsupported`: immediate bundling on a chain that does not mine

`immediate` mode sends each bundle and waits for its block, so it needs a chain that mines on its own. Use
`bundling: "manual"` (`--mode manual`) and mine yourself.

### `InvalidConfig` from `devnet bundler`

The message names the flag: `--rpc: is required for the dev bundler (an anvil's URL)`, or, for `alto` and
`rundler`, a missing config or manifest. Start the devnet with `devnet up` before attaching.

### An operation lands twice, or a receipt outlives its revert

The bundler was not told about a revert. Call `bundler.clear()` after you revert, or register its participant in
Effect.

## Related guides

- [Validate user operations with ERC-7562](../03_validate-user-operations-with-erc-7562/index.md)
- [Use Alto or Rundler](../04_use-alto-or-rundler/index.md)
- [Run a devnet for your app](../../09_running/01_run-a-devnet-for-your-app/index.md)
