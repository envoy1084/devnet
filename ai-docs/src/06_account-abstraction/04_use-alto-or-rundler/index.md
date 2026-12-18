# Using Alto and Rundler

Keep the main integration suite on the [dev bundler](../01_send-user-operations/index.md). It uses chain time
for validity windows and restores its mempool and receipts with each snapshot. You can replay a signed operation
after a revert without waiting for a separate process to resync.

Use Alto or Rundler for a compatibility test. For example, if your production bundler refuses to deploy an
account, run just that test with the same bundler and version. Keep the EntryPoint, account implementation
and calls fixed so that you can compare the estimates and validation errors.

## Before you start

- Start with [a chain that has the `aa` module](../01_send-user-operations/index.md).
- For Alto: `@pimlico/alto` 0.0.21 in your project, `pnpm add -D @pimlico/alto@0.0.21`. devnet does not install it,
  and supports this version only. Alto 0.0.21 runs on fastify 4, so keep its `fastify`, `@fastify/cors` and
  `@fastify/websocket` at the majors it declares: an override to fastify 5 crashes it.
- For Rundler: nothing to install on macOS (arm64, x64) or Linux with glibc (arm64, x64). devnet downloads the Rundler
  0.11.0 release on first use, checks its sha256 against a pinned digest, and keeps it in `DEVNET_CACHE_DIR`. On
  another system, build Rundler 0.11 and set `DEVNET_RUNDLER_BINARY`, or run it in Docker.

## Choose the bundler

Pass [`alto()`](../../../reference/modules/aa.md#alto) or [`rundler()`](../../../reference/modules/aa.md#rundler) as
the module's `bundler`:

```ts
// test/devnet.ts
import { defineDevnet, ethereum } from "devnet"
import { aa, alto, rundler } from "devnet/modules/aa"

export const WithAlto = defineDevnet({
  id: "with-alto",
  chains: { l1: ethereum() },
  modules: [aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"], bundler: alto() })]
})

export const WithRundler = defineDevnet({
  id: "with-rundler",
  chains: { l1: ethereum() },
  modules: [aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"], bundler: rundler() })]
})
```

Both start one bundler process per EntryPoint, behind one URL at `devnet.l1.aa.bundler.url`: Alto validates
factories correctly only when it serves one EntryPoint, and Rundler bundles on demand only with one builder.

## Send a user operation

Every `aa` member works as with the dev bundler:

```ts
// test/alto.ts
import { createDevnet } from "devnet"

import { WithAlto } from "./devnet.ts"

await using devnet = await createDevnet(WithAlto)

const owner = await devnet.accounts.derive("alto: owner", { fund: false })
const account = await devnet.l1.aa.accounts.simple({ owner })

const { receipt } = await devnet.l1.aa.sendUserOperation({
  account,
  calls: [{ to: "0x000000000000000000000000000000000000dEaD" }],
  sponsor: true
})

devnet.l1.aa.bundler!.kind // => "alto"
receipt.success // => true
```

Alto started in about 1.5 s and Rundler in about 0.6 s on an M-series Mac, against an instant dev bundler; each
user operation took about 0.4 s.

Both bundle in `manual` mode: operations wait until `flush()`. `sendUserOperation` flushes and waits for the
receipt. With viem's client, pass `bundleOnReceipt: true` to `devnet.l1.aa.bundler.client` so that waiting for
the receipt flushes first. `flush()` bundles every queued operation: Alto puts one operation per sender in a
bundle, so an account's operations on several nonce keys take a bundle each.

With Alto or Rundler, a bundler client of your own, such as `createBundlerClient` on `devnet.l1.aa.bundler.url`,
has its operation bundled when it asks for the receipt, as the dev bundler's default `immediate` mode would land
it. To hold operations on purpose, call `devnet.l1.aa.bundler!.setBundling("manual")`: then every client's
operations wait for `flush()` until the devnet reverts. devnet's own clients always wait for `flush()` or
`bundleOnReceipt`.

## Starting the bundler

- **Safe mode is on.** Both apply ERC-7562 with their own tracer on anvil 1.10's JS tracer. `alto({ safeMode: false })`
  and `rundler({ safeMode: false })` turn it off.
- **Staking.** `aa` stakes its paymasters and Kernel's factory with 1 ether for one day, as safe-mode bundlers
  require; Rundler refuses less than 1 ether.
- **Keys.** Executor and signer keys are derived per chain and EntryPoint and funded without a transaction. Alto reads
  them from a config file only your user can read, Rundler from its environment. Neither key is on a command line,
  and RPC and metrics bind `127.0.0.1`.
- **Alto is patched as it loads.** devnet starts Alto with Node's `--import` hooks, which patch a few of its files in
  memory: safe mode on anvil's tracer, validity windows on chain time, a `debug_bundler_clearState` that also forgets
  receipts, and a server on `127.0.0.1`. Nothing in `node_modules` is written. Every patched file is checked against
  a pinned sha256 first. The patches are GPL-3.0-or-later, as Alto is; `THIRD_PARTY_NOTICES.md` lists them.
- **Alto logs into the devnet.** Each Alto's lines are part of the devnet's logs under the chain, as `alto-0.7` and
  so on, so a slot's log and a failing test's report show them.
- **Rundler needs history.** Rundler keeps 64 blocks of history, so a chain below block 100 is mined up to block 100
  before Rundler starts. With `onRevert: "restart"` it keeps 16, because each start loads its history over one new
  connection per request, and each connection holds a local port in TIME_WAIT after Rundler exits.

## Restoring bundler state

A real bundler keeps its own state, which a devnet revert does not rewind. devnet resyncs a bundler a test used
before its next use, after the chains have reverted, so the same operation lands again and no receipt outlives
its operation. A bundler nobody used is left alone, except a Rundler that the revert takes back more blocks than
its history (64, or 16 with `onRevert: "restart"`): it restarts. Rundler's `"clear"` clears its mempools and
puts each signer's nonce back where Rundler's builder expects it, since the builder keeps that nonce in memory.
The resync runs before the first request that reaches the bundler's URL, whether it comes from the devnet's
process, a Vitest worker or a client of your own.

| Bundler     | `onRevert` default | Other choice                    |
| ----------- | ------------------ | ------------------------------- |
| `alto()`    | `"reset"`          | `"restart"` starts a new Alto   |
| `rundler()` | `"clear"`          | `"restart"` starts new Rundlers |

## Compare the bundlers

|                  | dev bundler                         | `alto()`                      | `rundler()`                              |
| ---------------- | ----------------------------------- | ----------------------------- | ---------------------------------------- |
| What runs        | In process                          | `@pimlico/alto` 0.0.21, yours | Rundler 0.11.0, a sha256-pinned download |
| Startup          | Instant                             | About 1.5 s                   | About 0.6 s, after mining to block 100   |
| ERC-7562         | With `validation: "full"`           | Safe mode, on by default      | Safe mode, on by default                 |
| Validity windows | Chain time                          | Chain time (patched)          | Wall clock                               |
| After a revert   | Its mempool reverts with the chains | Reset (default) or restart    | Clear (default) or restart               |
| `validate`       | Yes                                 | `Unsupported`                 | `Unsupported`                            |

For a test of a validation rule, use the dev bundler with [full validation](../03_validate-user-operations-with-erc-7562/index.md).
Different implementations can disagree. For example, Alto 0.0.21 exempts staked entities from some opcode bans.
The [comparison tests](https://github.com/envoy1084/devnet/blob/main/packages/devnet/test/conformance/divergences.ts)
list the cases and the rule behind each difference.

## Known limits

- Alto 0.0.21 validates EntryPoint v0.6 operations without safe mode, because its v0.6 simulation does not run on
  anvil. devnet logs a warning when that happens.
- Alto refuses a second sponsored account creation while another is queued, because it validates it with the
  paymaster's pending operations. Sending one at a time, as `sendUserOperation` does, works.
- Rundler refuses Simple7702 operations, because viem writes their factory as the `0x7702` marker.
- Rundler refuses the first operation of a Kernel 3.3 account in safe mode. In safe mode, Rundler 0.11 accepts a
  `CREATE2` during deployment only from the factory named in the operation. Kernel deploys through ZeroDev's
  FactoryStaker, which calls Kernel's factory, and that factory runs the `CREATE2`. Rundler has no option for this.
  Use `rundler({ safeMode: false })`, Alto, or the dev bundler. Kernel accounts with EIP-7702 have no factory and pass.
- Rundler checks validity windows against the wall clock, and has no option to use the chain's time. A window set on
  devnet's chain time can be refused, for example after you move the chain's clock forward. `genesisTimestamp: "now"`
  keeps the two clocks close while the chain's clock does not move. Alto and the dev bundler check windows on chain
  time.
- Neither runs on Tempo or Monad chains in this release: starting one fails with `Unsupported`.

## Configuration options

| `alto()` option | Default    | Meaning                                            |
| --------------- | ---------- | -------------------------------------------------- |
| `safeMode`      | `true`     | ERC-7562 validation with Alto's tracer             |
| `bundling`      | `"manual"` | `"auto"` bundles on Alto's own interval            |
| `executors`     | 3          | Executor keys; at least 3                          |
| `timeSource`    | `"chain"`  | `"wall"` checks validity windows on the wall clock |
| `onRevert`      | `"reset"`  | `"restart"` starts a new Alto after a revert       |
| `extraConfig`   | none       | Alto options by CLI name, merged last              |

| `rundler()` option   | Default     | Meaning                                                         |
| -------------------- | ----------- | --------------------------------------------------------------- |
| `safeMode`           | `true`      | `false` passes `--unsafe`                                       |
| `binary`             | none        | `{ path }` of a Rundler 0.11 binary                             |
| `runtime`            | `"binary"`  | `"docker"` runs the pinned image next to the chain              |
| `onRevert`           | `"restart"` | `"clear"` clears the mempools only                              |
| `maxVerificationGas` | 10,000,000  | The verification gas Rundler allows                             |
| `extraArgs`          | none        | Extra arguments; one that repeats a flag devnet sets is refused |

Both take `logLevel`. See [`Alto.Options`](../../../reference/effect/Alto.md#options) and
[`Rundler.Options`](../../../reference/effect/Rundler.md#options).

## Common errors

### `BinaryNotFound` for `@pimlico/alto`

Alto is not installed where devnet looks: your project, then devnet's own location. Run `pnpm add -D
@pimlico/alto@0.0.21`.

### `VersionUnsupported` for `@pimlico/alto`

Another Alto version is installed. devnet patches 0.0.21 only; install that version.

### `VersionUnsupported` for `fastify`

```text
fastify 5.12.8 is not supported (requires ^4.25.2); Alto 0.0.21 runs on this range only; remove your override of @pimlico/alto's fastify ("@pimlico/alto>fastify" in pnpm.overrides) and reinstall
```

Your project overrides one of Alto's fastify packages to another major, often to fix a security alert. Alto
0.0.21 crashes on fastify 5, so devnet refuses to start it. Remove the override named in the error, here
`"@pimlico/alto>fastify"`, and those of `@fastify/cors` and `@fastify/websocket` if you have them, then
reinstall. Alto binds `127.0.0.1` and runs only in tests.

### `PatchFailed`

A file devnet patches does not have the pinned hash: the package was edited or is not the published 0.0.21.
Reinstall it with `pnpm add -D @pimlico/alto@0.0.21`.

### `BinaryDownloadFailed`

Rundler could not be downloaded or its sha256 did not match. Check the network, or set `DEVNET_RUNDLER_BINARY`
to a Rundler 0.11 binary.

### `BundlerResyncFailed`

Resetting or restarting the bundler after a revert failed. The error names the bundler, the mode and the
bundler's answer. Try the other `onRevert` mode.

### `account uses banned opcode: CREATE2` from Rundler

The operation deploys its account through a second contract, as Kernel 3.3 does through its FactoryStaker.
Rundler's safe mode refuses that. See [Known limits](#known-limits).

### `User Operation expired or has an invalid time range` from Rundler

Rundler compares the operation's `validAfter` and `validUntil` with your computer's clock, not with the chain's.
If the chain's clock is ahead of or behind yours, run the test on Alto or the dev bundler. See [Known limits](#known-limits).

### `Unsupported` from `validate`

`bundler.validate` runs the dev bundler's full validation, which Alto and Rundler do not have. Validate with a
[standalone dev bundler](../05_run-a-standalone-bundler/index.md) on the same chain.

## Related guides

- [Validate user operations with ERC-7562](../03_validate-user-operations-with-erc-7562/index.md)
- [Run a standalone bundler](../05_run-a-standalone-bundler/index.md)
- [Run chains and services in Docker](../../09_running/02_run-chains-and-services-in-docker/index.md)
