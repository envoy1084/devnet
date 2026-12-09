# Installation

This guide installs devnet, its peer dependencies and anvil 1.10.1, and checks that your machine can run a devnet.

## Prerequisites

- Node 22.19 or later (the package's `engines`). Node 24 or later runs `await using` in plain `.ts` scripts, which the
  examples use; Node 22 cannot parse it.
- macOS or Linux. Windows support is best effort.
- A package manager: pnpm, npm, yarn or bun.

## Install anvil

devnet runs [anvil](https://getfoundry.sh) from Foundry, version 1.10.1. Install Foundry, then pin anvil:

```sh
curl -L https://foundry.paradigm.xyz | bash
foundryup --install v1.10.1
anvil --version
```

Output:

```text
anvil Version: 1.10.1
Commit SHA: 7c15a1dd0ca75f2b4d6d7961ac55aacbe5cf6378
```

devnet looks for anvil in this order and uses the first one it finds:

1. The path in the declaration's options: `defineDevnet({ chains, anvil: { binary: "/opt/foundry/bin/anvil" } })`.
2. `DEVNET_ANVIL_BINARY`.
3. Foundry's install directory: `$FOUNDRY_DIR/bin`, then `~/.foundry/bin`.
4. `PATH`.

A path from the declaration or from `DEVNET_ANVIL_BINARY` that names a missing file is an error: devnet does not fall
back to the other locations. anvil older than 1.10.1 is refused. A newer anvil runs with a warning, because devnet is
tested with 1.10.1.

## Install devnet

Install devnet with its three required peers: `effect`, `@effect/platform-node` and `viem`.

```sh
pnpm add -D devnet effect @effect/platform-node viem
```

With another package manager:

```sh
npm install --save-dev devnet effect @effect/platform-node viem
yarn add --dev devnet effect @effect/platform-node viem
bun add --dev devnet effect @effect/platform-node viem
```

## Add the optional peers you need

The optional peers enable one integration each. Install only the ones you use.

| Peer                    | Version           | Required | What it enables                                                           |
| ----------------------- | ----------------- | -------- | ------------------------------------------------------------------------- |
| `effect`                | `^4.2.0`          | yes      | The core devnet runs on, and the `devnet/effect` API                      |
| `@effect/platform-node` | `^4.2.0`          | yes      | Processes, files and HTTP on Node                                         |
| `viem`                  | `>=2.58.4 <3.0.0` | yes      | The clients, transports and chains every handle gives you                 |
| `vitest`                | `^5.1.0`          | no       | `devnet/vitest` and the `devnet/vitest/plugin` plugin                     |
| `@effect/vitest`        | `^4.2.0`          | no       | `devnet/vitest/effect`, for tests written as effects                      |
| `@playwright/test`      | `>=1.50.0 <2.0.0` | no       | `devnet/playwright`: dApp tests with an injected wallet                   |
| `permissionless`        | `^0.5.2`          | no       | Kernel and Safe accounts in the `aa` module (`PackageMissing` without it) |

For example, a Vitest suite needs `vitest` as well:

```sh
pnpm add -D vitest
```

The `aa` module's `alto()` bundler runs your own copy of `@pimlico/alto`, version 0.0.21: `pnpm add -D
@pimlico/alto@0.0.21`. It is not a peer dependency.

## Check your machine

Run `devnet doctor` in your project:

```sh
pnpm exec devnet doctor
```

Output (paths shortened):

```text
check                  status  detail
node                   ok      24.22.0
anvil                  ok      1.10.1 at /Users/you/.foundry/versions/foundry-rs/foundry/v1.10.1/anvil
ports                  ok      bound 127.0.0.1:61180
temp directory         ok      /var/folders/4x/T
cache directory        ok      /Users/you/project/.devnet/cache
@effect/platform-node  ok      4.2.0
@effect/vitest         ok      not installed (optional)
@playwright/test       ok      not installed (optional)
effect                 ok      4.2.0
permissionless         ok      not installed (optional)
viem                   ok      2.58.10
vitest                 ok      5.1.2
rundler                warn    no binary on PATH or in the cache (devnet downloads Rundler 0.11.0 on first use; or set DEVNET_RUNDLER_BINARY)
docker                 ok      /Users/you/.orbstack/run/docker.sock (API 1.47)
playwright browsers    ok      @playwright/test not installed (optional)
```

`doctor` checks Node against `engines`, anvil, a free port on `127.0.0.1`, the temp and cache directories, every peer,
Rundler, Docker and Playwright's browsers. It exits with an error when a check fails. A `warn` row is an optional
feature that is not ready, such as Rundler or Docker when nothing you declared uses them. `--config devnet.config.ts` makes what that declaration uses required, such as Docker for a chain in a
container. See [Check your machine](../guides/command-line/check-your-machine.md).

## Troubleshooting

### `BinaryNotFound`: anvil not found

The error lists every place devnet searched:
`anvil not found (searched: /Users/you/.foundry/bin/anvil, PATH); install it with: foundryup --install v1.10.1`. Run
`foundryup --install v1.10.1`, or set `DEVNET_ANVIL_BINARY` to the anvil binary. If `DEVNET_ANVIL_BINARY` is set,
check that the file it names exists.

### `VersionUnsupported`: anvil is too old

`anvil 1.9.0 is not supported (requires >=1.10.1)` means the first anvil devnet found is older than 1.10.1. Run
`foundryup --install v1.10.1`. If `DEVNET_ANVIL_BINARY` is set, it wins over Foundry's directory: point it at
anvil 1.10.1 or unset it.

### Node is too old

`devnet doctor` reports `node fail … is outside >=22.19.0`. Install Node 22.19 or later, or Node 24 to run the
examples' `await using` without a build step.

### `SyntaxError: Unexpected identifier` at `await using`

Node 22 cannot parse `await using`. Run the script on Node 24 or later, or call `await devnet.stop()` in a `finally`
block instead.

## Next steps

- [Quickstart](quickstart.md): start a devnet and test against it.
- [How devnet works](how-devnet-works.md): what happens when a devnet starts.
- [Check your machine](../guides/command-line/check-your-machine.md): `devnet doctor` and `devnet sweep` in depth.
