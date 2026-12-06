# devnet

Local blockchain environments for [viem](https://viem.sh), built on [Effect](https://effect.website).

`devnet` starts and manages local chains (anvil), account-abstraction infrastructure (EntryPoints,
bundlers, a paymaster) and Tempo, and hands you plain viem clients, transports and chains. The core
is written in Effect; most users work with the Promise API at the package root, and Effect users
import from `devnet/effect`.

> [!WARNING]
> `devnet` is under active development. The current release only contains the error model; the
> chain lifecycle, viem helpers and test-runner integrations are on the way.

## Install

```sh
pnpm add -D devnet effect @effect/platform-node viem
```

`effect`, `@effect/platform-node` and `viem` are peer dependencies: install them next to `devnet`.

## Usage

Every devnet failure is a `DevnetError` with a tagged `reason`:

```ts
import { isDevnetError } from "devnet"

try {
  // start a devnet (coming soon)
} catch (error) {
  if (isDevnetError(error) && error.reason._tag === "BinaryNotFound") {
    console.error(`Install ${error.reason.binary}: searched ${error.reason.searched.join(", ")}`)
  }
}
```

With Effect, handle the reasons you care about and let the rest propagate:

```ts
import { DevnetError } from "devnet/effect"
import * as Effect from "effect/Effect"

const program = Effect.fail(
  new DevnetError.DevnetError({
    module: "Anvil",
    method: "start",
    reason: new DevnetError.BinaryNotFound({ binary: "anvil", searched: ["PATH"] })
  })
).pipe(
  Effect.catchReason("DevnetError", "BinaryNotFound", (reason) => Effect.logError(reason.message))
)
```

## License

[Apache-2.0](./LICENSE)
