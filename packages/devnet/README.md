# devnet

Local blockchain environments for [viem](https://viem.sh), built on [Effect](https://effect.website).

`devnet` starts and manages local chains (anvil), account-abstraction infrastructure (EntryPoints,
bundlers, a paymaster) and Tempo, and hands you plain viem clients, transports and chains. The core
is written in Effect; most users work with the Promise API at the package root, and Effect users
import from `devnet/effect`.

> [!WARNING]
> `devnet` is under active development. The current release contains the error model and the
> process foundations (binaries, logs, ports, readiness); the chain lifecycle, viem helpers and
> test-runner integrations are on the way.

## Install

```sh
pnpm add -D devnet effect @effect/platform-node viem
```

`effect`, `@effect/platform-node` and `viem` are peer dependencies: install them next to `devnet`.

## Installing anvil

devnet runs [anvil](https://getfoundry.sh) 1.10.1 or newer. Install it with Foundry:

```sh
curl -L https://foundry.paradigm.xyz | bash
foundryup --install v1.10.1
```

devnet looks for anvil in this order and uses the first one it finds:

1. a path you pass explicitly;
2. `DEVNET_ANVIL_BINARY`;
3. Foundry's install directory: `$FOUNDRY_DIR/bin`, then `~/.foundry/bin`;
4. `PATH`;
5. a download of the pinned release, only when `DEVNET_DOWNLOAD=1`. The archive's sha256 is checked
   against a digest pinned in devnet, and the binary is kept in `DEVNET_CACHE_DIR` (default
   `$XDG_CACHE_HOME/devnet`, then `~/.cache/devnet`).

An older anvil fails with the command that installs a supported one. Rundler follows the same rules
with `DEVNET_RUNDLER_BINARY`.

## Errors

Every devnet failure is a `DevnetError` with a tagged `reason`, such as `BinaryNotFound`,
`StartupTimeout`, `ProcessCrashed` or `PortUnavailable`. Messages never contain secrets: fork URLs
are shortened to their host and API keys are redacted. Errors from viem calls are not wrapped.

```ts
import { isDevnetError } from "devnet"

try {
  // start a devnet (coming soon)
} catch (error) {
  if (isDevnetError(error) && error.reason._tag === "BinaryNotFound") {
    console.error(error.message)
    // anvil not found (searched: ~/.foundry/bin/anvil, PATH); install it with: foundryup --install v1.10.1
  }
}
```

With Effect, handle the reasons you care about and let the rest propagate. The reason union is
open: new reasons arrive in minor releases, so keep a default branch instead of matching
exhaustively.

```ts
import { DevnetError } from "devnet/effect"
import * as Effect from "effect/Effect"

declare const start: Effect.Effect<void, DevnetError.DevnetError>

const program = start.pipe(
  Effect.catchReasons("DevnetError", {
    BinaryNotFound: (reason) => Effect.logError(reason.message),
    PortUnavailable: (reason) => Effect.logError(`port ${reason.port} is taken`)
  }, (reason) => Effect.logError(`devnet failed: ${reason.message}`))
)
```

## License

[Apache-2.0](./LICENSE)
