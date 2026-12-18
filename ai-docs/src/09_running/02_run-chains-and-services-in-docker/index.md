# Running chains and services in Docker

Use a container when a test needs a particular node implementation or a service such as Postgres. You can keep
the other chains on the host.

Choose the URL from the point of view of the caller. A browser on the host and an indexer in another container
can reach the same chain through different addresses. Docker support is experimental.

## Before you start

- devnet and anvil 1.10.1 installed. See [Installation](../../01_devnet/01_installation/index.md).
- A Docker Engine on a unix socket, speaking API 1.41 or newer: Docker Engine on Linux, Docker Desktop, OrbStack,
  Colima, Rancher Desktop or Podman. `devnet doctor` checks it. See
  [Check your machine](../../10_debugging/01_check-your-machine/index.md).
- For compose projects, the `docker` CLI with its compose plugin.

## Check that devnet finds Docker

Check the engine from the process that will start the tests. A Docker CLI connected through a custom context can
see a different socket from the test runner.

Ask for the Engine with [`dockerInfo`](../../../reference/docker.md#dockerinfo) from `devnet/docker`:

```ts
// docker-info.ts
import { dockerInfo } from "devnet/docker"

console.log(await dockerInfo())
```

```text
{
  serverVersion: '29.8.2',
  serverApiVersion: '1.56',
  os: 'linux',
  arch: 'arm64',
  runtime: 'orbstack',
  socket: '/Users/alice/.orbstack/run/docker.sock'
}
```

devnet talks to the Engine over its unix socket, with no Docker SDK. It takes the first socket that answers, in
this order:

1. the `socket` option;
2. `DOCKER_HOST`;
3. the current docker context (`DOCKER_CONTEXT`, else `currentContext` in `~/.docker/config.json`);
4. `/var/run/docker.sock`;
5. the sockets of Docker Desktop, OrbStack, Colima, Rancher Desktop, rootless Docker and Podman.

A socket named by the option or by `DOCKER_HOST` is the only one tried, as the docker CLI does. `tcp://` and
`ssh://` hosts are refused.

## Run a chain in a container

Give a chain the [`anvil()`](../../../reference/docker.md#anvil) backend to run it from Foundry's pinned image
instead of a local process:

```ts
// devnet.config.ts
import { defineDevnet, ethereum } from "devnet"
import { anvil } from "devnet/docker"

export default defineDevnet({ chains: { l1: ethereum({ backend: anvil() }) } })
```

```ts
// main.ts
import { createDevnet } from "devnet"
import config from "./devnet.config.ts"

await using devnet = await createDevnet(config)
console.log(devnet.l1.rpcUrl, await devnet.l1.client.getChainId())
```

```text
http://127.0.0.1:32888 31337
```

The chain handle is the same as for a local anvil: snapshots, the devnet clock and funding all work.
`createDevnet` connects to Docker only when a declaration needs it: a chain on a container backend, a stack, or
Rundler from its image.

The chain's instance directory is mounted at the same path, so state files work unchanged. devnet still runs the
local anvil binary once to read the flags it supports, so anvil 1.10.1 must be installed.

## Run the real Tempo node or Nitro

Two engines run a real node instead of anvil, for checks against the node itself:

| Backend          | Use it with                           | Chain                                       |
| ---------------- | ------------------------------------- | ------------------------------------------- |
| `tempoNode()`    | `tempo({ backend: tempoNode() })`     | Tempo 1.19.1, chain id 1337, hardfork T15   |
| `nitroDevnode()` | `custom({ backend: nitroDevnode() })` | Arbitrum Nitro in dev mode, chain id 412346 |

```ts
// devnet.real-nodes.ts
import { custom, defineDevnet, tempo } from "devnet"
import { nitroDevnode, tempoNode } from "devnet/docker"

export default defineDevnet({
  chains: {
    pay: tempo({ backend: tempoNode() }),
    arb: custom({ backend: nitroDevnode() })
  }
})
```

Real nodes have no anvil cheats and no snapshots. `setBalance`, `snapshot`, `revert` and `devnet.clock` fail
with `Unsupported` naming the engine, so give their tests a devnet per file. On the Tempo node, `fundFeeToken`
funds through the node's faucet. See [Use Tempo chains](../../03_chains/04_use-tempo/index.md) and [Relay Arbitrum messages](../../07_cross-chain/03_relay-arbitrum-messages/index.md).

## Start a database for a test

[`postgres()`](../../../reference/docker.md#postgres) declares a Postgres 17 server with its data on tmpfs and a random
password. [`startContainer`](../../../reference/docker.md#startcontainer) runs it until the `await using` block
ends:

```ts
// db.ts
import { postgres, startContainer } from "devnet/docker"

const db = postgres({ database: "app" })

await using running = await startContainer(db)
const url = `postgres://postgres:${db.password}@127.0.0.1:${running.ports.postgres.port}/app`
console.log(running.ports.postgres.port, running.internal)
```

```text
32887 { postgres: 'http://postgres:5432' }
```

Every named port is published on a free port of `127.0.0.1`. `running.internal` holds the URLs other containers
of the same network use. Leaving the block stops the container (`SIGTERM`, then `SIGKILL` after 5 seconds) and
removes it with its volumes.

Declare any other image with [`container`](../../../reference/docker.md#container). Readiness decides when
`startContainer` resolves:

```ts
// web.ts
import { container, startContainer } from "devnet/docker"
import { Container } from "devnet/effect"

const web = container({
  name: "web",
  image: "busybox:1.37.0",
  command: ["httpd", "-f", "-p", "8080", "-h", "/www"],
  files: { "/www/index.html": "hello from a container" },
  ports: { http: 8080 },
  readiness: Container.http("http")
})

await using running = await startContainer(web)
console.log(await fetch(running.ports.http.url).then((response) => response.text()))
```

```text
hello from a container
```

| Readiness                                    | Ready when                                                 |
| -------------------------------------------- | ---------------------------------------------------------- |
| `Container.http(port, { path, status })`     | a GET answers `status` (200 by default)                    |
| `Container.rpc(port, { chainId, minBlock })` | the port answers `eth_chainId`                             |
| `Container.log(pattern)`                     | an output line matches                                     |
| `Container.healthy`                          | the health check passes (the default with a `healthcheck`) |
| `Container.completed`                        | the container exits with code 0, for one-shot jobs         |
| `Container.all(...)`                         | every strategy passes                                      |

Without `readiness` or `healthcheck`, a container is ready once it starts. Readiness races the container's exit
and `startupTimeout` (60 seconds by default).

## Run services next to the devnet

A **stack** is several containers on a network of their own, reaching each other by service name. Enable one in
a devnet with `Stack.module`, and it starts with the chains and stops with them:

```ts
// devnet.indexing.ts
import { defineDevnet, ethereum } from "devnet"
import { container, postgres, stack } from "devnet/docker"
import { Container, Stack } from "devnet/effect"

const db = postgres({ database: "indexer" })

const indexing = stack("indexing", {
  services: {
    db,
    indexer: container({
      name: "indexer",
      image: "ghcr.io/acme/indexer:1.4.0",
      ports: { http: 42069 },
      readiness: Container.http("http", { path: "/health" })
    })
  },
  dependsOn: { indexer: { db: "healthy" } },
  env: ({ services, chains }) => ({
    indexer: {
      DATABASE_URL: `postgres://postgres:${db.password}@${services.db.alias}:5432/indexer`,
      RPC_URL: chains["l1"]!.rpcUrl
    }
  })
})

export default defineDevnet({
  chains: { l1: ethereum() },
  modules: [Stack.module(indexing)({ chains: ["l1"] })]
})
```

```ts
// indexing.ts
import { createDevnet } from "devnet"
import config from "./devnet.indexing.ts"

await using devnet = await createDevnet(config)
console.log(devnet.l1.indexing.services.indexer.ports.http)
```

```text
http://127.0.0.1:32894
```

The indexer's environment, read from inside the container:

```text
DATABASE_URL=postgres://postgres:<password>@db:5432/indexer
RPC_URL=http://host.docker.internal:57047
```

- `dependsOn` starts services in waves: `started`, `healthy` or `completed` decides what a service waits for. They stop
  in reverse order. A cycle fails with `Unsupported` naming the services.
- `env` gets each chain's URL as containers reach it, not the host's `127.0.0.1` URL.
- A `postgres()` service in an enabled stack is restored with the chains: a snapshot copies the database into a
  template, and a revert recreates it from there. Outside a stack, register
  [`Container.isolatePostgres`](../../../reference/effect/Container.md#isolatepostgres) yourself.
- Workers that attach to the devnet read the service URLs from its manifest and need no Docker access.

To run a stack without a devnet, use [`startStack`](../../../reference/docker.md#startstack).

## Open a chain in Otterscan

[`otterscan({ rpcUrl })`](../../../reference/docker.md#otterscan) serves the Otterscan explorer. It runs in your browser,
so give it the chain's host URL:

```ts
// explorer.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { otterscan, startContainer } from "devnet/docker"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
await using explorer = await startContainer(otterscan({ rpcUrl: devnet.l1.rpcUrl }))
console.log(`open ${explorer.ports.http.url}`)
```

```text
open http://127.0.0.1:32895
```

## Run a compose project

[`compose`](../../../reference/docker.md#compose) runs an existing compose file through `docker compose`. Name the ports
you want back as `[service, containerPort]`:

```yaml
# compose.yaml
services:
  web:
    image: busybox:1.37.0
    command: ["sh", "-c", "mkdir -p /www && echo hello > /www/index.html && exec httpd -f -p 8080 -h /www"]
    ports:
      - "127.0.0.1::8080"
```

```ts
// compose.ts
import { compose, startCompose } from "devnet/docker"

const app = compose("web", { files: ["./compose.yaml"], ports: { web: ["web", 8080] } })

await using running = await startCompose(app)
console.log(running.project, running.ports.web.url)
```

```text
devnet-31651-7a-web-l53o http://127.0.0.1:32892
```

- The compose file must publish each port you name. `"127.0.0.1::8080"` publishes it on a free loopback port; a port
  published on every interface works, with a warning.
- The project gets a unique name and devnet's labels, and starts with `up --wait` (120 seconds by default).
- Teardown runs `down -v`, so its volumes go too.
- A service with `network_mode: host` is refused unless you pass `allowHostNetwork: true`.

## Using Effect

The Promise functions wrap `Container.run`, `Stack.run` and `Compose.run`, which need the
[`Docker`](../../../reference/effect/Docker.md#docker) service and a scope:

```ts
// src/web.ts
import { NodeRuntime, NodeServices } from "@effect/platform-node"
import { Container, Docker } from "devnet/effect"
import { Console, Effect, Layer } from "effect"

const web = Container.make({
  name: "web",
  image: "busybox:1.37.0",
  command: ["httpd", "-f", "-p", "8080", "-h", "/www"],
  files: { "/www/index.html": "hello from a container" },
  ports: { http: 8080 },
  readiness: Container.http("http")
})

const program = Effect.gen(function*() {
  const handle = yield* Container.run(web)
  const body = yield* Effect.promise(() => fetch(handle.ports.http.url).then((response) => response.text()))
  yield* Console.log(handle.ports.http.url, body)
})

const DockerLive = Docker.layer().pipe(Layer.provide(NodeServices.layer))

program.pipe(Effect.scoped, Effect.provide(DockerLive), NodeRuntime.runMain)
```

```text
http://127.0.0.1:32896 hello from a container
```

For chains on container backends, provide
[`Platform.layerNodeDocker`](../../../reference/effect/Platform.md#layernodedocker). It provides what
`createDevnet` provides for a declaration that runs containers: Node's processes, files and HTTP, the binary
resolver, ports, and Docker. Chains that ask for a container run in Docker, and the others run as local
processes:

```ts
// src/devnet.ts
import { Chain, Container, Devnet, Platform } from "devnet/effect"
import { Layer } from "effect"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum({ backend: Container.anvil() }) }) {}

export const LocalLive = Devnet.layer(Local).pipe(Layer.provide(Platform.layerNodeDocker))
```

[`Platform.layerFor(Local)`](../../../reference/effect/Platform.md#layerfor) picks `layerNodeDocker` for a declaration
that needs Docker and the Node platform without Docker otherwise.

## Reach the host from a container

Containers devnet starts map `host.docker.internal` to the host. Where that name leads depends on the Engine:

- **Docker Desktop, OrbStack, Colima, Rancher Desktop (macOS and Linux desktops):** `host.docker.internal` reaches the
  host's loopback, so a chain on `127.0.0.1` is reachable.
- **Docker Engine on Linux:** `host.docker.internal` is the bridge gateway, and a server bound to `127.0.0.1` is not
  listening there.

[`Docker.fromContainers(url)`](../../../reference/effect/Docker.md#fromcontainers) handles both: it rewrites a host URL
for containers and, on a Linux engine, relays a gateway port to the loopback for as long as its scope lives. The
relay answers only containers on Docker's bridge network or on networks this devnet created; other containers on
the host are refused. A stack's `env` receives chain URLs through it already.

```ts
// src/rpc-for-containers.ts
import { Docker } from "devnet/effect"
import { Effect } from "effect"

export const rpcForContainers = (rpcUrl: string) =>
  Effect.gen(function*() {
    return yield* Docker.fromContainers(rpcUrl) // "http://host.docker.internal:57047" on OrbStack
  })
```

devnet never uses host networking for its own containers.

## Pre-pull the pinned images

Every image devnet runs is pinned by tag and digest: Foundry's anvil, the Tempo node, Nitro, Rundler, Postgres
and Otterscan. Pull them before the tests in CI, so no test waits on a registry:

```ts
// scripts/images.ts
import { Docker } from "devnet/effect"

for (const image of Docker.pinnedImages) console.log(image)
```

```sh
node scripts/images.ts | xargs -n1 docker pull
```

Images you declare yourself are pulled when missing (`pull: "missing"`). Private registries use the docker
config's `auths` and credential helpers, or the `auth` option.

## Clean up after a crash

Every container, network and volume devnet creates carries `devnet.*` labels: the session, the owner's pid and
host, and a time to live (one day). A devnet stopped normally removes its own. When its process was killed, the
next `Docker.layer` sweeps the resources whose owner is gone, and you can sweep on demand:

```sh
pnpm exec devnet sweep --dry-run
```

```text
processes: would stop 0, removed 0 stale pid file(s)
docker: would remove 0 container(s), 0 network(s), 0 volume(s), 0 compose project(s)
```

`devnet sweep` also stops leftover anvil processes. `--no-docker` skips Docker, and `--older-than "2 hours"`
also removes resources older than that. [`sweep()`](../../../reference/docker.md#sweep) from `devnet/docker` does
the Docker part from code. A sweep never touches the current session.

## Configuration options

The options of `container` that matter most:

| Option           | Default     | What it does                                               |
| ---------------- | ----------- | ---------------------------------------------------------- |
| `ports`          | none        | Port name to container port, each published on `127.0.0.1` |
| `readiness`      | started     | When the container counts as ready                         |
| `files`          | none        | Container path to contents, copied in before the start     |
| `env`            | none        | Environment; `Redacted` values stay out of logs            |
| `pull`           | `"missing"` | `"missing"`, `"always"` or `"never"`                       |
| `startupTimeout` | 60 seconds  | How long readiness may take                                |
| `stopTimeout`    | 5 seconds   | Between `SIGTERM` and `SIGKILL`                            |
| `hostAccess`     | `true`      | Maps `host.docker.internal` to the host                    |

See [`Container.Options`](../../../reference/effect/Container.md#options) for the rest, and
[`Docker.Options`](../../../reference/effect/Docker.md#options) for `apiVersion`, `sweep` and `ttlSeconds`.

## Common errors

### `DockerUnavailable`: Docker Engine not reachable

```text
Docker Engine not reachable (tried /tmp/nope.sock (DOCKER_HOST: missing)); start Docker (Docker Desktop, OrbStack, Colima, Podman), or set DOCKER_HOST or the socket option
```

No socket answered. Start the runtime, or point `DOCKER_HOST` or `docker context use` at its socket. A stale
`DOCKER_HOST` hides every other socket, because it is the only one tried.

### `DockerUnavailable`: the Docker host is not a unix socket

`DOCKER_HOST` or the `socket` option names a `tcp://` or `ssh://` host. devnet supports unix sockets only: use a
docker context with a `unix://` endpoint.

### `DockerUnavailable`: the Engine is too old

The Engine speaks an API older than 1.41, usually an old Podman. Upgrade the runtime.

### `DockerUnavailable`: docker compose is not installed

`startCompose` needs the `docker` CLI and its compose plugin on `PATH`. Containers and stacks do not.

### `ContainerFailed` before it was ready

```text
container busybox:1.37.0 exited (status 3) before it was ready
```

The container exited while devnet waited for readiness. `error.reason.exitCode` has its exit code and
`error.reason.logs` its last output lines. Run the image by hand with the same command to see why.

### `ContainerFailed` while starting the compose project: port is not published

The compose file does not publish a port named in `ports`. Add `"127.0.0.1::<port>"` to the service's `ports`.

### `ContainerFailed` while pulling

A pull from a private registry such as `ghcr.io` failed with 401 or 403. Run `docker login ghcr.io`, or pass
`auth`.

### `StartupTimeout` from a container

Readiness did not pass within `startupTimeout`. Check that the readiness port and path match what the service
serves, or raise `startupTimeout` for slow images.

### `Unsupported … tempo-node` or `… nitro`

The real nodes have no anvil cheats, snapshots or clock control. Use the anvil-backed family for those tests.

### A container cannot reach a chain on Linux

On a Linux engine, `host.docker.internal` reaches the bridge gateway, not the loopback. Use
`Docker.fromContainers` with the chain's `rpcUrl` instead of building the URL by hand.

## Related guides

- [Use Tempo chains](../../03_chains/04_use-tempo/index.md)
- [Relay Arbitrum messages](../../07_cross-chain/03_relay-arbitrum-messages/index.md)
- [Write a process module](../../08_modules/03_write-a-process-module/index.md)
- [Troubleshooting](../../10_debugging/03_troubleshooting/index.md)
