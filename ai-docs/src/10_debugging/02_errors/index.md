# Errors

Use `isDevnetError` to narrow an unknown error from a Promise. In an Effect program you can match on the typed
failure directly. In either case, use `reason._tag` to decide whether you can recover.

For example, a CLI can suggest a different port for `PortUnavailable`. A test expecting a specific contract
revert should still fail if the node could not start.

```mermaid
flowchart LR
  E[DevnetError] --> W["module, method, chain"]
  E --> R["reason: _tag and fields"]
  R --> M[message]
```

## The shape of a `DevnetError`

| Field     | Holds                                                                        |
| --------- | ---------------------------------------------------------------------------- |
| `module`  | The part of devnet that failed: `Binary`, `ChainClock`, `Snapshot`, `Devnet` |
| `method`  | The operation: `resolve`, `warp`, `revert`, `l1.mine`                        |
| `chain`   | The chain's name, when the failure belongs to one chain                      |
| `reason`  | A tagged value: `reason._tag` is `ClockBackwards`, and its fields say more   |
| `message` | The reason's message, prefixed with `[chain]` when there is one              |

The reason's own fields are typed per tag. `ClockBackwards` has `chain`, `latest` and `target`;
`PortUnavailable` has
`host` and `port`. When a reason has a cause, such as viem's error, it is the error's `cause` too, so stack
traces and
`Error.cause` chains stay intact.

## Catch a reason with Promises

Narrow the caught value with `isDevnetError`, exported by `devnet`, then switch on `reason._tag`:

```ts
// warp.ts
import { createDevnet, defineDevnet, ethereum, isDevnetError } from "devnet"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))

try {
  await devnet.clock.warp(new Date("2025-01-01T00:00:00Z"))
} catch (error) {
  if (!isDevnetError(error) || error.reason._tag !== "ClockBackwards") throw error
  console.log(error.message)
}
```

Output:

```text
[l1] chain l1 is already at 1767225600, past 1735689600
```

Every rejection of a Promise handle is an `Error`: a `DevnetError`, viem's own error from a direct `client`
call, or
`signal.reason` when you aborted the call.

## Catch a reason with Effect

A `DevnetError` is a tagged error in the error channel. `Effect.catchReason` handles one reason, and
`Effect.catchReasons` handles several with a fallback for the rest:

```ts
// start.ts
import { DevnetError } from "devnet/effect"
import { Effect } from "effect"

declare const start: Effect.Effect<void, DevnetError.DevnetError>

export const program = start.pipe(
  Effect.catchReasons("DevnetError", {
    BinaryNotFound: (reason) => Effect.logError(reason.message),
    PortUnavailable: (reason) => Effect.logError(`port ${reason.port} is taken`)
  }, (reason) => Effect.logError(`devnet failed: ${reason.message}`))
)
```

The set of reasons is open: minor releases add new ones. Keep a fallback instead of matching every tag.

## Common reasons

The full list, with every field, is in the [`DevnetError` reference](../../../reference/effect/DevnetError.md#reasons).

| Reason               | What it means                                                          | What to do                                                            |
| -------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `BinaryNotFound`     | anvil is not in any place devnet searched; the message lists them      | `foundryup --install v1.10.1`, or set `DEVNET_ANVIL_BINARY`           |
| `VersionUnsupported` | The anvil found is older than 1.10.1                                   | Install 1.10.1, or point `DEVNET_ANVIL_BINARY` at it                  |
| `InvalidConfig`      | An option is invalid, such as a hardfork the family lacks              | Fix the option the message names                                      |
| `StartupTimeout`     | A process was not ready in time; `lastOutput` has its last lines       | Read `lastOutput`; start fewer chains at once on a busy CI            |
| `ProcessCrashed`     | anvil or another process exited; `outputTail` has its last 50 lines    | Read `outputTail`: a bad flag, an unreachable fork                    |
| `ContractReverted`   | A `send` or call reverted; the revert is decoded to the deepest call   | Fix the call, or assert the revert                                    |
| `ClockBackwards`     | `warp` targeted a time a chain has passed                              | Revert to a snapshot to go back                                       |
| `SnapshotNotFound`   | The snapshot was dropped by a revert to an earlier one, or a restart   | Take a new snapshot after the revert                                  |
| `IsolationFailed`    | A revert could not complete, often a request still in flight           | Await every write before the test ends                                |
| `StateInvalid`       | A state file or cache layer is missing or stale                        | Run `devnet state build`, or unset `DEVNET_CACHE=frozen`              |
| `Unsupported`        | The operation does not apply, such as Tempo verbs on another family    | Use a chain or backend that supports it                               |
| `Disposed`           | The devnet was stopped before or during the call                       | Keep the handle alive until every call has settled                    |
| `NotProvided`        | `Devnet.chain(D, …)` ran without the layer that provides it (a defect) | Provide `Devnet.layer(D)`, or wrap the suite in `DevnetTest.layer(D)` |

## Errors that are not `DevnetError`

- `DeclarationError` is thrown by `defineDevnet` for a declaration that breaks a rule, such as a reserved chain name.
  The type checker reports the same rules first.
- Direct calls on a chain's viem `client` reject with viem's errors, unchanged. Through `use` and the handle's verbs,
  they become reasons such as `RpcFailed` and `ContractReverted`.
- Assertions from `devnet/assert` throw `DevnetAssertionError`.

## Secrets stay out of errors

Error messages, logs and test failure reports never contain secrets. A fork URL is shortened to its host
(`https://eth-mainnet.g.alchemy.com`), header values and API keys become `<redacted>`, and any URL that is not local
loses its path, query and credentials. Logs are redacted before a line is stored, so a secret is never kept,
streamed
or attached to a failing test. See [`Redaction`](../../../reference/effect/Redaction.md).

## Related guides

- [Troubleshooting](../03_troubleshooting/index.md): reasons with their causes and fixes.
- [Effect and Promise APIs](../../01_devnet/05_effect-and-promise-apis/index.md): how the two APIs report errors.
- [Debug reverts and traces](../../05_contracts/05_debug-reverts-and-traces/index.md): read a `ContractReverted` in depth.
