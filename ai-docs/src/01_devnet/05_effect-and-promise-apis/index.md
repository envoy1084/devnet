# Effect and Promise APIs

If your application already uses Effect, you can provide a devnet as a layer and access its chains as services.
For scripts and tests that use `async` and `await`, import `createDevnet` from `devnet`.

Both APIs use the same implementation. Choose the API that fits the lifetime of the resource in your application.

```mermaid
flowchart LR
  D[Declaration] --> C[Effect core]
  C --> E["devnet/effect: layers and effects"]
  C --> P["devnet: Promise handles"]
```

## When to use which

Use the Promise API when your code and tests are Promise code: scripts, Vitest, Playwright, a dApp. It needs no
Effect
knowledge, although `effect` is installed as a peer.

Use the Effect API when your code is written with [Effect](https://effect.website): you get typed errors, scopes that
stop every process on interruption, `@effect/vitest` layers, and services that modules can require. A devnet whose
modules need services of their own can only start with `Devnet.layer`; `createDevnet` refuses it with a type error.

Process modules are written with the Effect API. Setup modules can be written with either.

## The same devnet, twice

With Promises, [`createDevnet`](../../../reference/devnet.md#createdevnet) returns a handle:

```ts
// devnet.config.ts
import { defineDevnet, ethereum } from "devnet"

export default defineDevnet({ chains: { l1: ethereum() } })
```

```ts
// main.ts
import { createDevnet } from "devnet"
import Local from "./devnet.config.ts"

await using devnet = await createDevnet(Local)
const snapshot = await devnet.snapshot()
await devnet.clock.advance("1 day")
await devnet.revert(snapshot)
console.log("chain id:", devnet.l1.chainId)
```

With Effect, [`Devnet.layer`](../../../reference/effect/Devnet.md#layer) is a layer that starts the devnet, and the program
reads the chain from its service. Effect comes with devnet; install `effect` and `@effect/platform-node`
yourself, within
`^4.2.1`, when your code imports them, so both share one copy:

```ts
// main-effect.ts
import { NodeRuntime } from "@effect/platform-node"
import { ChainClock, Devnet, Platform, Snapshot } from "devnet/effect"
import { Console, Effect, Layer } from "effect"
import Local from "./devnet.config.ts"

const LocalLive = Devnet.layer(Local).pipe(Layer.provide(Platform.layerFor(Local)))

const program = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  const snapshot = yield* Snapshot.take(Local)
  yield* ChainClock.advance(Local, "1 day")
  yield* Snapshot.revert(Local, snapshot)
  yield* Console.log("chain id:", l1.chainId)
})

program.pipe(Effect.provide(LocalLive), NodeRuntime.runMain)
```

[`Platform.layerFor(Local)`](../../../reference/effect/Platform.md#layerfor) provides what `createDevnet` provides: Node's
processes, files and HTTP, the binary resolver, ports, and Docker when the declaration needs it. Bind the layer
to a
constant and reuse it: each layer value builds its own devnet.

## How names correspond

| Promise (`devnet`)                          | Effect (`devnet/effect`)                                                     |
| ------------------------------------------- | ---------------------------------------------------------------------------- |
| `defineDevnet({ id, chains, modules })`     | `Devnet.define(record)`, or `Devnet.make(id).add(chains)`                    |
| `ethereum()`, `opStack()`, `fork()`, …      | `Chain.ethereum()`, `Chain.opStack()`, `Source.fork()`, …                    |
| `await createDevnet(Local)`                 | `Devnet.layer(Local)`                                                        |
| `devnet.l1`                                 | `yield* Devnet.chain(Local, "l1")`                                           |
| `devnet.l1.setBalance(p)`, `send(r)`, …     | `l1.setBalance(p)`, `l1.send(r)`, … (effects)                                |
| `devnet.l1.use((client) => …)`              | `l1.use((client) => …)`                                                      |
| `devnet.l1.treasury`                        | `l1.treasury`, or `yield* Devnet.module(Local, "l1", "treasury")`            |
| `devnet.snapshot()`, `revert(s)`, `reset()` | `Snapshot.take(Local)`, `Snapshot.revert(Local, s)`, `Snapshot.reset(Local)` |
| `await using _ = await devnet.isolate()`    | `Snapshot.scoped(Local)`, `Snapshot.isolated(Local)`                         |
| `devnet.clock.advance(by)`                  | `ChainClock.advance(Local, by)`                                              |
| `devnet.accounts.derive(label)`             | `Accounts.derive(Local, label)`                                              |
| `devnet.manifest()`                         | `Devnet.describe(Local)`                                                     |
| `devnet.logs()` (an `AsyncIterable`)        | the handle's `logs` (a `Stream`)                                             |
| `devnet.stop()`, or leaving `await using`   | closing the layer's scope                                                    |

`client`, `chain`, `transport` and `accounts` are the same objects on both handles. A module's helper that
returns a
Promise runs as an effect on the Effect handle, and an Effect helper runs as a Promise on the Promise handle.

`Devnet.chain(Local, "l1")` is an `Effect` of the chain's handle, so `Effect.map` and `Effect.flatMap` take it as
well as `yield*`. A union of names (`"l1" | "op"`) gives one handle that requires both chains, and `Devnet.layer`
provides them. Its `client` has the actions both chains share, so `client.extend(myActions)` works on it. Type your
actions on viem's `Client`, not `PublicClient`: a devnet client signs with a dev account, and `PublicClient` has
none.

## Errors on both sides

Both APIs fail with the same [`DevnetError`](../../../reference/effect/DevnetError.md#devneterror), whose `reason` is
tagged: `ClockBackwards`, `ContractReverted`, `PortUnavailable`. A Promise rejects with it; an effect fails with
it in
its error channel, where `Effect.catchReason` handles one reason. Calls made directly on a viem `client` reject
with
viem's own errors in both APIs. Calls through `use` and the handles' verbs turn them into `DevnetError` reasons.
See
[Errors](../../10_debugging/02_errors/index.md).

## Cancellation

Every async member of a Promise handle takes `{ signal }` as its last argument. When the signal aborts, the call
stops
its requests and rejects with `signal.reason`, as `fetch` does:

```ts
// cancel.ts
import { createDevnet } from "devnet"
import Local from "./devnet.config.ts"

await using devnet = await createDevnet(Local)
await devnet.clock.advance("1 day", { signal: AbortSignal.timeout(5_000) })
```

`createDevnet`'s own `signal` cancels startup only, and stops whatever had started. After `stop()`, calls reject
with
the reason `Disposed`. In the Effect API, interruption plays the role of the signal: interrupting an effect
aborts its
requests, and closing the layer's scope stops every process.

## Related guides

- [Errors](../../10_debugging/02_errors/index.md): catching reasons in both APIs.
- [Test with @effect/vitest](../../02_testing/03_test-with-effect-vitest/index.md): the Effect API in tests.
- [Write a process module](../../08_modules/03_write-a-process-module/index.md): extend a devnet with Effect.
