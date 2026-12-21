# Writing a process module

Use a process module for a service such as an indexer that follows a chain while your test runs. Start it in the
module scope and wait for its health check before exposing its URL.

If the indexer stores a cursor, register it for isolation as well. After a revert, an indexer that still
remembers a later block can skip events in the next test.

## Before you start

- Node 22.19 or later and anvil 1.10.1: see [Installation](../../01_devnet/01_installation/index.md).
- A declaration: see [Declarations and chains](../../01_devnet/04_declarations-and-chains/index.md).
- Basic Effect: a process module's `start` is an effect, even when you use the Promise API.
- The program to run, which takes its port as an argument and answers a health check.

## Prepare the program

The service needs a readiness check the module can wait for. A spawned process may still be opening its database
when the first request arrives.

The indexer in this example is a Node HTTP server that takes its port and the chain's RPC URL as arguments, and
can save and restore its state over HTTP.

```js
// indexer/server.mjs
import { createServer } from "node:http"

const arg = (name) => process.argv[process.argv.indexOf(name) + 1]
let state = { events: 0 }
const saved = []

createServer((request, response) => {
  const url = new URL(request.url, "http://localhost")
  if (url.pathname === "/health") return response.end("ok")
  if (url.pathname === "/snapshot") {
    saved.push(structuredClone(state))
    return response.end(JSON.stringify({ id: saved.length - 1 }))
  }
  if (url.pathname === "/revert") {
    state = structuredClone(saved[Number(url.searchParams.get("id"))])
    return response.end("{}")
  }
  if (url.pathname === "/events" && request.method === "POST") state.events++
  response.setHeader("content-type", "application/json")
  response.end(JSON.stringify({ rpc: arg("--rpc"), ...state }))
}).listen(Number(arg("--port")), "127.0.0.1", () => console.log(`indexer listening on ${arg("--port")}`))
```

## Define the module

[`Module.define`](../../../reference/effect/Module.md#define) takes a **contribution** type, the fields the module adds
to its chains' handles, and then the module's `name` and `start`:

```ts
// src/indexer.ts
import { Module, Readiness, Sidecar } from "devnet/effect"
import { Effect } from "effect"

interface Indexer extends Module.Contribution {
  readonly effect: { readonly indexer: { readonly url: string } }
  readonly promise: { readonly indexer: { readonly url: string } }
}

const call = (url: string) => Effect.promise(() => fetch(url).then((response) => response.json()))

export const indexer = Module.define<Indexer>()({
  name: "indexer",
  identifier: "my-app/indexer",
  start: (context, options: { readonly script: string }) =>
    Effect.gen(function*() {
      const chain = context.chain(context.chains[0]!)
      const sidecar = yield* Sidecar.Sidecar
      const server = yield* sidecar.run({
        name: "indexer",
        chain: chain.name,
        command: {
          binary: "node",
          args: (ports) => [options.script, "--port", String(ports["http"]), "--rpc", chain.rpcUrl]
        },
        ports: { http: "allocate" },
        endpoints: (ports, host) => ({ http: `http://${host}:${ports["http"]}` }),
        readiness: Readiness.http({ endpoint: "http", path: "/health" })
      })
      const url = server.endpoints["http"]!
      return {
        chain: () => ({ indexer: { url } }),
        promise: () => ({ indexer: { url } }),
        participants: [{
          identifier: `module/${chain.name}/indexer`,
          kind: "module",
          chains: [chain.name],
          snapshot: Effect.map(call(`${url}/snapshot`), (body) => (body as { readonly id: number }).id),
          revert: (id) => Effect.asVoid(call(`${url}/revert?id=${String(id)}`))
        }],
        logs: server.logs.lines,
        manifest: () => ({ url })
      }
    }),
  attach: (_context, _options, entries) =>
    Effect.sync(() => ({
      chain: (chain) => ({ indexer: { url: String(entries[chain]?.["url"]) } }),
      promise: (chain) => ({ indexer: { url: String(entries[chain]?.["url"]) } })
    }))
})
```

`start` runs after the module's chains are ready, in a scope that lives as long as the devnet. The sidecar stops
when that scope closes: when the devnet stops, fails to start, or the process is interrupted.

`chain` gives the fields of the Effect handle and `promise` those of the Promise handle. A module that returns
only `chain` adds nothing to `createDevnet`'s handle, whatever its contribution type says.

## Run the program as a sidecar

[`Sidecar.Sidecar`](../../../reference/effect/Sidecar.md#sidecar) runs a process with the same supervision as anvil: its
own process group, a pid file for `devnet sweep`, log capture, and crash reports.

| Spec field  | What it does                                                                                    |
| ----------- | ----------------------------------------------------------------------------------------------- |
| `command`   | The binary (a path, or a name on `PATH` such as `"node"`) and its arguments, built from ports   |
| `ports`     | Named ports: `"allocate"` (a free port before start), `"discover"` (read from output), a number |
| `endpoints` | URLs by name, from the final ports and the host                                                 |
| `readiness` | When it is ready: `Readiness.http`, `rpc`, `logLine`, or several with `all` and `any`           |
| `chain`     | The chain its log lines and errors name                                                         |

Readiness races the process's exit and a timeout, so a program that crashes on start fails at once with its last
output lines. See [`Sidecar.Spec`](../../../reference/effect/Sidecar.md#spec) for the rest, and
`Sidecar.restartable` for a process that must be restarted in place.

## Serve HTTP in this process

A module whose server is a few handlers, such as a gateway or a mock API, needs no program of its own.
[`Module.serve`](../../../reference/effect/Module.md#serve) serves an Effect HTTP app until `start`'s scope closes,
so it stops with the devnet, and returns its URL:

```ts
import { Module } from "devnet/effect"
import { Effect } from "effect"
import { HttpServerRequest, HttpServerResponse } from "effect/http"

interface Echo extends Module.Contribution {
  readonly effect: { readonly echo: { readonly url: string } }
  readonly promise: { readonly echo: { readonly url: string } }
}

export const echo = Module.define<Echo>()({
  name: "echo",
  start: () =>
    Effect.gen(function*() {
      const url = yield* Module.serve(Effect.gen(function*() {
        const request = yield* HttpServerRequest.HttpServerRequest
        return HttpServerResponse.text(request.url)
      }))
      return { chain: () => ({ echo: { url } }), promise: () => ({ echo: { url } }), manifest: () => ({ url }) }
    }),
  attach: (_context, _options, entries) =>
    Effect.succeed({
      chain: (chain) => ({ echo: { url: String(entries[chain]?.["url"]) } }),
      promise: (chain) => ({ echo: { url: String(entries[chain]?.["url"]) } })
    })
})
```

It listens on `127.0.0.1` and a free port unless `host` and `port` say otherwise; a port in use fails with
`PortUnavailable`.

With `requestLog: true` the server records the method and path of every request it serves.
[`Module.servedRequests(url)`](../../../reference/effect/Module.md#servedrequests) reads them over HTTP, so a test in
any worker can count what a route served:

```ts
import { Module } from "devnet/effect"
import { Effect } from "effect"

declare const url: string

export const dnsQueries = Effect.map(
  Module.servedRequests(url),
  (served) => served.filter((request) => request.path.startsWith("/dns/")).length
)
```

The log only grows. Snapshots and reverts leave it alone, so compare counts before and after.

## Enable it and use it

A process module is enabled like any module, with its options and its chains:

```ts
// scripts/indexer.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { indexer } from "../src/indexer.ts"

const Local = defineDevnet({
  chains: { app: ethereum() },
  modules: [indexer({ chains: ["app"], script: "indexer/server.mjs" })]
})

await using devnet = await createDevnet(Local)
const { url } = devnet.app.indexer

const snapshot = await devnet.snapshot()
await fetch(`${url}/events`, { method: "POST" })
console.log(await (await fetch(`${url}/events`)).json())

await devnet.revert(snapshot)
console.log(await (await fetch(`${url}/events`)).json())
```

```text
{ rpc: 'http://127.0.0.1:62834', events: 1 }
{ rpc: 'http://127.0.0.1:62834', events: 0 }
```

The revert put the indexer's state back with the chain's, because the module registered an isolation
participant. `devnet.isolate()`, `reset()` and the test-runner integrations use the same snapshots.

The sidecar's output joins the devnet's logs with `source: "indexer"`, so `devnet.logs()` shows `indexer
listening on 62837` next to anvil's lines.

## Revert the module's state with the devnet

A **participant** is state that devnet snapshots and reverts together with the chains. `snapshot` returns a
token, and `revert(token)` returns to it; the token must stay usable after a revert, since a test cycle reverts
to one snapshot many times.

Chains are snapshotted first and reverted last. An optional `quiesce` pauses the participant while that happens,
for a process that writes to the chains on its own. See
[`Isolation.Participant`](../../../reference/effect/Isolation.md#participant) and [Isolation and snapshots](../../02_testing/05_isolation-and-snapshots/index.md).

## Let workers attach

Test-runner workers use a devnet that another process started. They call `attach` instead of `start`, with the
entries `manifest` returned for each chain, and start nothing.

A module without `attach` cannot be used from a worker: attaching fails with an `Unsupported` reason that names
the module. In a private copy of a devnet (`Devnet.layerIsolated`), `start` runs again with `context.mode` set
to `"isolated"`.

## Using Effect

`createDevnet` provides the `Sidecar` service. With `Devnet.layer`,
[`Platform.layerFor(Local)`](../../../reference/effect/Platform.md#layerfor) provides it, with the rest of what
`createDevnet` provides: Node's processes, files and HTTP, the binary resolver, ports, and Docker when the
declaration needs it:

```ts
// src/main.ts
import { NodeRuntime } from "@effect/platform-node"
import { Chain, Devnet, Platform } from "devnet/effect"
import { Effect, Layer } from "effect"
import { indexer } from "./indexer.ts"

class Local extends Devnet.make("local")
  .add({ app: Chain.ethereum() })
  .enable(indexer({ chains: ["app"], script: "indexer/server.mjs" }))
{}

const LocalLive = Devnet.layer(Local).pipe(Layer.provide(Platform.layerFor(Local)))

const program = Effect.gen(function*() {
  const app = yield* Devnet.chain(Local, "app")
  yield* Effect.log(app.indexer.url)
})

NodeRuntime.runMain(program.pipe(Effect.provide(LocalLive)))
```

```text
[05:29:33.525] INFO (#2): http://127.0.0.1:62203
```

A service that `start` reads, other than `Sidecar`, becomes a requirement of `Devnet.layer`. `createDevnet`
refuses such a declaration with a type error.

## Configuration options

| Field        | Meaning                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------- |
| `name`       | The module's name, unique in a devnet                                                        |
| `identifier` | Its identity in errors and manifests (`"my-app/indexer"`); the name by default               |
| `start`      | `(context, options)`: starts the process and returns the module's **instance**               |
| `attach`     | `(context, options, entries)`: builds the instance in a worker from the manifest entries     |
| `dependsOn`  | Modules that start first, by `{ name }`; `context.dependency(name)` returns their instance   |
| `requires`   | Chain capabilities the module needs: `"aa"`, `"deposit"`, `"blobs"` or `"tempoTransactions"` |

The instance can also add `services` to `Devnet.layer`'s output and members to the devnet handle itself.
`context` gives the chains (`context.chain(name)`), setup module outputs (`context.outputs(module, chain)`), a
directory of the module's own and the isolation registry. See
[`Module.Instance`](../../../reference/effect/Module.md#instance) and
[`Module.StartContext`](../../../reference/effect/Module.md#startcontext).

## Common errors

### `devnet.app.indexer` is `undefined`

The instance returns `chain` but no `promise`. Return both: `chain` feeds the Effect handle, `promise` the
Promise handle.

### `ModuleFailed` during start

`start` failed on the chain the message names; the error's `cause` holds the original failure. A sidecar failure
carries its own reason: `ReadinessFailed` or `StartupTimeout` when the program never became ready,
`ProcessCrashed` with the exit code and last output lines when it exited.

### `PortUnavailable`

A fixed port in `ports` is taken, or the program could not bind the port it was given. Use `"allocate"`, and
pass the port to the program through `command.args`.

### `Unsupported`: attaching to module

A worker attached to a devnet whose module has no `attach`. Add `attach`, and return what it needs from
`manifest`.

### The program keeps running after a crash

The owning process was killed before its finalizers ran. Run `pnpm devnet sweep` to stop it. See [Check your machine](../../10_debugging/01_check-your-machine/index.md).

## Related guides

- [Write a setup module](../02_write-a-setup-module/index.md)
- [Modules](../01_modules/index.md)
- [Run chains and services in Docker](../../09_running/02_run-chains-and-services-in-docker/index.md)
- [examples/custom-module](https://github.com/envoy1084/devnet/tree/main/examples/custom-module)
