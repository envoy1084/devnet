# Check your machine

This guide checks that a machine can run devnet with `devnet doctor`, and removes what killed runs left behind with
`devnet sweep`.

## Prerequisites

- devnet installed in the project. See [Installation](../../getting-started/installation.md).

## Run the checks

```sh
pnpm exec devnet doctor
```

Output:

```text
check                  status  detail
node                   ok      26.13.1
anvil                  ok      1.10.1 at /Users/you/.foundry/versions/foundry-rs/foundry/v1.10.1/anvil
ports                  ok      bound 127.0.0.1:57878
temp directory         ok      /var/folders/4x/d_1q9wsj6md579kk5_hspqlc0000gn/T
cache directory        ok      /Users/you/app/.devnet/cache
@effect/platform-node  ok      4.2.0
@effect/vitest         ok      4.2.0
@playwright/test       ok      1.65.2
effect                 ok      4.2.0
permissionless         ok      0.5.2
viem                   ok      2.58.10
vitest                 ok      5.1.2
rundler                warn    no binary on PATH or in the cache (devnet downloads Rundler 0.11.0 on first use; or set DEVNET_RUNDLER_BINARY)
docker                 ok      /Users/you/.orbstack/run/docker.sock (API 1.47)
playwright browsers    ok      /Users/you/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing
```

Each check is `ok`, `warn` or `fail`. `devnet doctor` exits with code 1 when any check fails, and 0 otherwise:
warnings never fail it.

| Check                 | What it checks                                                      | Fails when                                            |
| --------------------- | ------------------------------------------------------------------- | ----------------------------------------------------- |
| `node`                | The Node version against devnet's `engines` (22.19.0 or later)      | Node is older                                         |
| `anvil`               | The anvil devnet finds, and its version                             | No anvil, or one older than 1.10.1; a newer one warns |
| `ports`               | That a process can bind a free port on `127.0.0.1`                  | Binding fails                                         |
| `temp directory`      | That the OS temp directory is writable                              | It is not writable                                    |
| `cache directory`     | That the module cache directory, or its nearest parent, is writable | It is not writable                                    |
| one per peer          | Each peer dependency is installed, in its supported range           | A required peer is missing or out of range            |
| `rundler`             | A Rundler binary on `PATH`, `DEVNET_RUNDLER_BINARY` or the cache    | Never, unless the declaration uses Rundler            |
| `docker`              | A Docker Engine socket that answers                                 | Never, unless the declaration needs Docker            |
| `playwright browsers` | Chromium, when `@playwright/test` is installed                      | Never; a missing Chromium warns                       |

An optional peer (`@playwright/test`, `@effect/vitest`, `vitest`, `permissionless`) that is not installed is `ok`;
one installed outside its range warns. The checks write nothing: the cache directory check probes the nearest
directory that exists, so it never creates the cache.

## Check what your declaration needs

Pass the config with `--config`. The declaration then decides which optional checks must pass:

```sh
pnpm exec devnet doctor --config devnet.config.ts
```

A declaration that runs a chain or a stack in a container turns a `docker` warning into a failure. One whose `aa`
module uses `rundler()` does the same for `rundler`. Use `--export <name>` when the declaration is a named export.

## Read the checks as JSON

```sh
pnpm exec devnet doctor --json
```

Output, first entries:

```json
[
  {
    "name": "node",
    "status": "ok",
    "detail": "26.13.1"
  },
  {
    "name": "anvil",
    "status": "ok",
    "detail": "1.10.1 at /Users/you/.foundry/versions/foundry-rs/foundry/v1.10.1/anvil"
  }
]
```

Each entry has `name`, `status` and `detail`, and `hint` when a check has a fix to suggest. The exit code follows the
same rule as the table.

## Clean up after a killed run

devnet stops every process it starts when its program ends, by Ctrl-C, a test that finishes, or an error. A program
killed with `SIGKILL`, or ended by `process.exit`, cannot: its anvils, bundlers and containers can outlive it. Each
process has a pid file in `DEVNET_STATE_DIR` (default `<tmpdir>/devnet-<uid>`), so devnet can find them later.

List what is left behind first:

```sh
pnpm exec devnet sweep --dry-run
```

Output, after a `devnet up` killed with `SIGKILL`:

```text
processes: would stop 1, removed 0 stale pid file(s)
  anvil (pid 95189, session 95176-63066cde)
docker: would remove 0 container(s), 0 network(s), 0 volume(s), 0 compose project(s)
```

Then stop them:

```sh
pnpm exec devnet sweep --no-docker
```

Output:

```text
processes: stopped 1, removed 0 stale pid file(s)
  anvil (pid 95189, session 95176-63066cde)
```

`devnet sweep` stops only processes whose owning program is gone. A process of a devnet that still runs is skipped,
and so is a pid that now belongs to another program. A pid file whose process already exited is removed.

On Docker, `devnet sweep` removes the containers, networks, volumes and compose projects of a session whose owner
process on this machine is gone, or that outlived its time to live (24 hours by default). It never touches the
current session. Without a Docker Engine, it skips Docker and says so.

Every devnet that starts also sweeps orphaned processes in the background, so you rarely need `devnet sweep` by hand.

> [!WARNING]
> **`--older-than` removes Docker resources by age alone, even those of a devnet that is still running.** It replaces
> each session's time to live: `--older-than "2 hours"` removes every devnet container created more than two hours
> ago. Run it with `--dry-run` first.

## Options

| Command         | Flag                 | What it does                                                 |
| --------------- | -------------------- | ------------------------------------------------------------ |
| `devnet doctor` | `--config <path>`    | Require what this declaration uses                           |
|                 | `--export <name>`    | The export that holds the declaration (default `default`)    |
|                 | `--json`             | Print the checks as JSON                                     |
| `devnet sweep`  | `--dry-run`          | List what would be stopped or removed; change nothing        |
|                 | `--older-than <age>` | Remove Docker resources older than this, such as `"2 hours"` |
|                 | `--no-docker`        | Sweep processes only                                         |
|                 | `--json`             | Print the report as JSON                                     |

Every `devnet` command exits with code 0 on success, 1 when the command or a check fails, and 2 on a usage error,
such as an unknown command or flag. `devnet --help` and `devnet <command> --help` list every flag.

To run a bundler from the command line, see [Run a standalone bundler](../account-abstraction/run-a-standalone-bundler.md).

## Troubleshooting

### `anvil` fails with "install it with: foundryup --install v1.10.1"

devnet found no anvil, or one older than 1.10.1. Install 1.10.1 with Foundry, or set `DEVNET_ANVIL_BINARY` to its
path.

### A peer fails with "not installed"

The project lacks a required peer, such as `viem` or `effect`. Install it with the range the hint prints. Run
`devnet doctor` from the project's root, where its `node_modules` are.

### `docker` fails with `--config`

The declaration runs something in a container and no Docker Engine answers. Start Docker Desktop, OrbStack, Colima,
Rancher Desktop or Podman, or point `DOCKER_HOST` at its socket.

### `InvalidConfig`: "--older-than: "soon" is not a duration"

`--older-than` takes a duration with a unit, such as `"30 minutes"` or `"2 hours"`.

### `devnet sweep` lists nothing, but an anvil still runs

The process belongs to a devnet whose program is still alive, or it was started with another `DEVNET_STATE_DIR`.
Run `devnet sweep` with the same `DEVNET_STATE_DIR` as the program that started it.

## Next steps

- [Run a devnet for your app](./run-a-devnet-for-your-app.md)
- [Check and build state in CI](./check-and-build-state-in-ci.md)
- [Errors](../../concepts/errors.md)
- [Troubleshooting](../../troubleshooting.md)
