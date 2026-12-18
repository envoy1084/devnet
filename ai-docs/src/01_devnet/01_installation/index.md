# Installation

Install devnet in the workspace that runs the integration tests. If the project already uses viem, check its
version against the peer dependency before adding another copy.

The examples below use pnpm. Use the package manager that owns your lockfile.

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

devnet looks for anvil in this order and uses the first one it finds:

1. The path in the declaration's options: `defineDevnet({ chains, anvil: { binary: "/opt/foundry/bin/anvil" } })`.
2. `DEVNET_ANVIL_BINARY`.
3. Foundry's install directory: `$FOUNDRY_DIR/bin`, then `~/.foundry/bin`.
4. `PATH`.

A path from the declaration or from `DEVNET_ANVIL_BINARY` that names a missing file is an error: devnet does not
fall
back to the other locations. anvil older than 1.10.1 is refused. A newer anvil runs with a warning, because
devnet is
tested with 1.10.1.

## Install devnet

Install devnet with viem, its one required peer:

```sh
pnpm add -D devnet viem
```

With another package manager:

```sh
npm install --save-dev devnet viem
yarn add --dev devnet viem
bun add --dev devnet viem
```

devnet runs on [Effect](https://effect.website), which comes with it as a dependency: the Promise API needs nothing
else. If you use the Effect API (`devnet/effect`), install `effect` yourself, and `@effect/platform-node` when
your code
imports it, at versions in devnet's range (`^4.2.1`), so your code and devnet share one copy:

```sh
pnpm add effect@^4.2.1 @effect/platform-node@^4.2.1
```

## Add the optional peers you need

The optional peers enable one integration each. Install only the ones you use.

| Peer               | Version           | Required | What it enables                                                           |
| ------------------ | ----------------- | -------- | ------------------------------------------------------------------------- |
| `viem`             | `>=2.58.4 <3.0.0` | yes      | The clients, transports and chains every handle gives you                 |
| `vitest`           | `^5.1.0`          | no       | `devnet/vitest` and the `devnet/vitest/plugin` plugin                     |
| `@effect/vitest`   | `^4.2.1`          | no       | `devnet/vitest/effect`, for tests written as effects                      |
| `@playwright/test` | `>=1.50.0 <2.0.0` | no       | `devnet/playwright`: dApp tests with an injected wallet                   |
| `permissionless`   | `^0.5.2`          | no       | Kernel and Safe accounts in the `aa` module (`PackageMissing` without it) |

For example, a Vitest suite needs `vitest` as well:

```sh
pnpm add -D vitest
```

The `aa` module's `alto()` bundler runs your own copy of `@pimlico/alto`, version 0.0.21: `pnpm add -D
@pimlico/alto@0.0.21`. It is not a peer dependency. Alto 0.0.21 runs on fastify 4: do not override its `fastify`,
`@fastify/cors` or `@fastify/websocket` to a newer major.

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
@effect/vitest         ok      not installed (optional)
@playwright/test       ok      not installed (optional)
permissionless         ok      not installed (optional)
viem                   ok      2.58.10
vitest                 ok      5.1.2
rundler                warn    no binary on PATH or in the cache (devnet downloads Rundler 0.11.0 on first use; or set DEVNET_RUNDLER_BINARY)
docker                 ok      /Users/you/.orbstack/run/docker.sock (API 1.47)
playwright browsers    ok      @playwright/test not installed (optional)
```

`doctor` checks Node against `engines`, anvil, a free port on `127.0.0.1`, the temp and cache directories, every
peer,
Rundler, Docker and Playwright's browsers. It exits with an error when a check fails. A `warn` row is an optional
feature that is not ready, such as Rundler or Docker when nothing you declared uses them. `--config
devnet.config.ts` makes what that declaration uses required, such as Docker for a chain in a
container. See [Check your machine](../../10_debugging/01_check-your-machine/index.md).

## Troubleshooting

### `BinaryNotFound`: anvil not found

The error lists every place devnet searched:
`anvil not found (searched: /Users/you/.foundry/bin/anvil, PATH); install it with: foundryup --install v1.10.1`.
Run
`foundryup --install v1.10.1`, or set `DEVNET_ANVIL_BINARY` to the anvil binary. If `DEVNET_ANVIL_BINARY` is set,
check that the file it names exists.

### `VersionUnsupported`: anvil is too old

`anvil 1.9.0 is not supported (requires >=1.10.1)` means the first anvil devnet found is older than 1.10.1. Run
`foundryup --install v1.10.1`. If `DEVNET_ANVIL_BINARY` is set, it wins over Foundry's directory: point it at
anvil 1.10.1 or unset it.

### Node is too old

`devnet doctor` reports `node fail … is outside >=22.19.0`. Install Node 22.19 or later, or Node 24 to run the
examples' `await using` without a build step.

### Two copies of viem in a workspace (TS2883)

TypeScript reports that a type "cannot be named without a reference to" a viem inside another package's
`node_modules`. pnpm resolved two viem copies that differ only in viem's optional `zod` peer: one for devnet,
and one
for your packages. This happens when a root dependency such as `@pimlico/alto` brings `zod` 3 while your workspace
uses `zod` 4. Add the `zod` your workspace uses to the root `devDependencies`, run `pnpm install`, and check that
`pnpm why viem` lists one version.

### `SyntaxError: Unexpected identifier` at `await using`

Node 22 cannot parse `await using`. Run the script on Node 24 or later, or call `await devnet.stop()` in a
`finally`
block instead.

## Related guides

- [Quickstart](../02_quickstart/index.md): start a devnet and test against it.
- [How devnet works](../03_how-devnet-works/index.md): what happens when a devnet starts.
- [Check your machine](../../10_debugging/01_check-your-machine/index.md): `devnet doctor` and `devnet sweep` in depth.
