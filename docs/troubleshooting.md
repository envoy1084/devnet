# Troubleshooting

This page lists the errors and symptoms you are most likely to hit, with the cause and the fix for each.

Every devnet failure is a `DevnetError` whose `reason._tag` names what went wrong. A message about one chain starts
with its name in brackets (`[l1]`). No message contains a secret: fork URLs are reduced to their host. Read the tag first:

```ts
// start.ts
import { createDevnet, defineDevnet, ethereum, isDevnetError } from "devnet"

try {
  await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
  console.log(await devnet.l1.client.getChainId())
} catch (error) {
  if (!isDevnetError(error)) throw error
  console.error(error.reason._tag, error.message)
}
```

`devnet doctor` checks Node, anvil, ports, writable directories, peers and Docker in one go. See
[Check your machine](guides/command-line/check-your-machine.md). For how errors are built and caught, see
[Errors](concepts/errors.md).

## Starting a devnet

### `BinaryNotFound`

```text
anvil not found (searched: DEVNET_ANVIL_BINARY=/opt/nope/anvil, /Users/alice/.foundry/bin/anvil, PATH); install it with: foundryup --install v1.10.1
```

devnet found no anvil in `DEVNET_ANVIL_BINARY`, Foundry's install directory or `PATH`. Install it with
`foundryup --install v1.10.1`, point `DEVNET_ANVIL_BINARY` at a binary, or set `DEVNET_DOWNLOAD=1` to download the
pinned release. See [Installation](getting-started/installation.md).

### `VersionUnsupported`

The anvil devnet found is older than 1.10.1. Run `foundryup --install v1.10.1`. A newer anvil runs with a warning,
because devnet is tested on 1.10.1.

### `PortUnavailable`

```text
[l1] port 8545 on 127.0.0.1 is in use
```

The chain asks for a fixed port (`anvil: { server: { port: 8545 } }`) and another process holds it, often an anvil
from a killed run. Remove the fixed port so anvil picks a free one, or stop the other process: `devnet sweep` stops
devnet's own leftovers.

### `StartupTimeout`

A process did not become ready in time: 15 seconds for anvil, 90 seconds for a fork, 60 seconds for a container. The
reason's `lastOutput` holds the process's last lines. A slow fork RPC is the usual cause; pin a block and use a
faster endpoint. With Effect, `Anvil.StartupTimeout` and `Anvil.ForkStartupTimeout` change the limits.

### `ProcessCrashed`

```text
[l1] anvil (pid 30604) exited with code 2 during startup
```

anvil exited by itself. Its last 50 output lines are in `error.reason.outputTail` and name the cause. Two common
ones: a state file anvil cannot parse (load it through [`StateFile`](reference/effect/StateFile.md) to get a
`StateInvalid` instead), and a fork of an old block on an RPC without archive data (`failed to create genesis`; use an
archive endpoint). Stopping a devnet is never reported as a crash.

### `ReadinessFailed`

The process started but can never become ready. For anvil, it reports another hardfork than the one declared
(`anvil_nodeInfo reports hardfork …`): the binary is a build without that hardfork, so install the release with
`foundryup`. From `layerAttach`, the node in the manifest is gone or was replaced by another one: restart the devnet
that wrote the manifest.

### `ForkUnavailable`

```text
[l1] fork RPC at 127.0.0.1:9 is unreachable
```

anvil could not reach the fork's RPC. Check the URL and key in your environment, and that the endpoint serves the
chain. See [Fork a live chain](guides/chains-and-state/fork-a-live-chain.md).

### `PackageMissing`

An optional peer a feature needs is not installed, such as `permissionless` for the `aa` module's Kernel and Safe
accounts. Install the package the message names, at the range it names: `pnpm add -D permissionless`.

## State, time and isolation

### `StateInvalid`

A state file failed its checks: its hash does not match, it was written for another chain, or by a newer anvil. Write
it again from the right chain. See [Save and load chain state](guides/chains-and-state/save-and-load-chain-state.md).
With `DEVNET_CACHE=frozen`, the same tag means a setup module's cached layer is missing or stale: run
`devnet state build` and commit the cache. See
[Check and build state in CI](guides/command-line/check-and-build-state-in-ci.md).

### `ClockBackwards`

```text
[l1] chain l1 is already at 1767225600, past 1577836800
```

A `warp` or `advance` asked for a time before the chain's latest block. Block timestamps only increase: warp to a
later time, or `revert` to a snapshot taken before that time. See
[Move chain time](guides/chains-and-state/move-chain-time.md).

### `IsolationFailed`

A snapshot, revert or reset could not complete. The most common detail is `requests still in flight after 2s`: a
test started a write it never awaited, and the revert refused to let it land on the next test's state. Await every
send in the test. The reason's `participant` names what failed (a chain, the bundler, the relayer). See
[Isolation and snapshots](concepts/isolation-and-snapshots.md).

## Docker

### `DockerUnavailable`

```text
Docker Engine not reachable (tried /tmp/nope.sock (DOCKER_HOST: missing)); start Docker (Docker Desktop, OrbStack, Colima, Podman), or set DOCKER_HOST or the socket option
```

No Docker Engine answered on a unix socket. Start the runtime, or point `DOCKER_HOST` or `docker context use` at its
socket. The other details are a `tcp://` or `ssh://` host (unix sockets only), an Engine older than API 1.41, and a
missing `docker compose`. See
[Run chains and services in Docker](guides/docker/run-chains-and-services-in-docker.md#troubleshooting).

## Symptoms

### Processes or containers are left after a crash

A run killed with `SIGKILL` or `process.exit` cannot stop what it started. List and stop the leftovers:

```sh
pnpm exec devnet sweep --dry-run
pnpm exec devnet sweep
```

```text
processes: would stop 0, removed 0 stale pid file(s)
docker: would remove 0 container(s), 0 network(s), 0 volume(s), 0 compose project(s)
```

`devnet sweep` stops the anvil and helper processes whose owner is gone, and removes their Docker containers,
networks and volumes. The process backend and `Docker.layer` also sweep on start. Run Effect programs with
`NodeRuntime.runMain`, so Ctrl-C stops every process before exit.

### The first run is slow

The first run builds every setup module's layer, pulls Docker images, and, for forks, reads the upstream chain. Later
runs start from the cache in `.devnet/cache` and run no setup. Build the cache ahead with `devnet state build`, commit
it for CI, and pull `Docker.pinnedImages` before the tests. A fork without a pinned `blockNumber` is never cached. See
[Cache module state](guides/modules/cache-module-state.md).

## Next steps

- [Errors](concepts/errors.md)
- [Check your machine](guides/command-line/check-your-machine.md)
- [Cache module state](guides/modules/cache-module-state.md)
