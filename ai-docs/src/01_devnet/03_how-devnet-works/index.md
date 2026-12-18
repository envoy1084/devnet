# How devnet works

A declaration describes the environment your application needs. How you start it depends on who should own the
processes.

Use `createDevnet` for a script, a runner integration for a test suite, or `devnet up` to share a running devnet
with an application. In each case the declaration can live in the same TypeScript module.

## A declaration becomes handles

In the following example, `op` settles on `l1`. Naming the parent lets devnet start the chains in dependency order.

```ts
// devnet.config.ts
import { defineDevnet, ethereum, opStack } from "devnet"

export default defineDevnet({ chains: { l1: ethereum(), op: opStack({ parent: "l1" }) } })
```

Starting it gives you a **handle** for the devnet and one per chain. Each chain name becomes a member:
`devnet.op` is
the `op` chain, with its viem `client`, `rpcUrl`, dev `accounts` and verbs such as `setBalance` and `send`. The
devnet handle holds what spans every chain: `clock`, `snapshot`, `revert`, `reset`, `accounts.derive` and `stop`.

```ts
// main.ts
import { createDevnet } from "devnet"
import Local from "./devnet.config.ts"

await using devnet = await createDevnet(Local)
await devnet.op.client.getBlockNumber() // => 0n
devnet.op === devnet.chains.op // => true
```

See [Declarations and chains](../04_declarations-and-chains/index.md).

## Chains run as anvil processes

Each chain is one [anvil](https://getfoundry.sh) 1.10.1 process. devnet starts it on a free port of `127.0.0.1`, in a
process group of its own, with settings that make runs repeatable: an explicit hardfork, a genesis time pinned to
2026-01-01T00:00:00Z, and a fixed interval between block timestamps.

Chains start after their parents, modules after their chains, and everything else at once. The first failure stops
what already started, so a failed start leaves no process behind. Stopping the devnet, or Ctrl-C, stops every
process.

A chain can also run in a Docker container behind the same handle. See
[Run chains and services in Docker](../../09_running/02_run-chains-and-services-in-docker/index.md).

## Modules add state and processes

A **module** extends a devnet. A **setup module** prepares chain state with code (deploy tokens, install ERC-4337)
once, and devnet caches the result, so the next run loads it instead of running the setup again. A **process
module**
runs a process next to the chains, such as a bundler or the cross-chain relayer.

Both add typed fields to the chains they run on: `devnet.l1.tokens`, `devnet.l1.aa`. See
[Modules](../../08_modules/01_modules/index.md).

## The baseline makes resets cheap

Once every chain and module is ready, devnet takes the **baseline**: a **snapshot** of every chain and of every
process module's state. `devnet.reset()` returns to it in milliseconds, without restarting anything. See
[Isolation and snapshots](../../02_testing/05_isolation-and-snapshots/index.md).

## Tests attach to slots

Test runners do not start a devnet per test, or per file. The Vitest plugin and Playwright's global setup start one
devnet per worker, called a **slot**, before any worker runs. Each worker attaches to its slot's chains from the
slot's **manifest**, the JSON that describes a running devnet. Around every test, the worker asks the main process,
over a local control channel, to snapshot and then revert the slot.

```mermaid
sequenceDiagram
  participant Main as Main process
  participant Slot as Slot devnet
  participant Worker as Worker
  Main->>Slot: start chains and modules, take baseline
  Main->>Worker: manifest of its slot
  Worker->>Slot: attach (starts nothing)
  Worker->>Main: snapshot, over the control channel
  Worker->>Slot: run the test
  Worker->>Main: revert, over the control channel
```

Because a slot runs one test at a time, tests run in parallel across slots, never within one. See
[Test with Vitest](../../02_testing/02_test-with-vitest/index.md).

## Two APIs over one core

devnet's core is written in [Effect](https://effect.website). The package root, `devnet`, runs that core behind
Promises: `createDevnet` returns a handle whose methods return Promises and reject with a `DevnetError`.
`devnet/effect`
exposes the same core as effects, layers and services. Both start the same processes and share one declaration. See
[Effect and Promise APIs](../05_effect-and-promise-apis/index.md).

## Related guides

- [Quickstart](../02_quickstart/index.md): start a devnet and test against it.
- [Declarations and chains](../04_declarations-and-chains/index.md): everything a declaration can say.
- [Test with Vitest](../../02_testing/02_test-with-vitest/index.md): slots and isolation in a real suite.
