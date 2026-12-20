# Reusing a deployment across runs

Use a state file to start another chain from a prepared deployment. For branching within a running test, use a
[snapshot](../../02_testing/05_isolation-and-snapshots/index.md) instead.

A useful check after loading a file is to read a value written by the deployment. An RPC responding successfully
only tells you that the node started.

## Before you start

- devnet and anvil 1.10.1 installed. See [Installation](../../01_devnet/01_installation/index.md).
- A declaration. See [Declare chains](../01_declare-chains/index.md).

## Choose where a chain starts

Decide whether you need the contents of an existing chain or a fresh genesis allocation. A state file also
carries information about the chain head.

Every chain declares a **source**, the state it starts from. The four sources are exported from `devnet`, and as
[`Source`](../../../reference/effect/Source.md) from `devnet/effect`:

| Source                                              | The chain starts from                                                          |
| --------------------------------------------------- | ------------------------------------------------------------------------------ |
| [`empty()`](../../../reference/devnet.md#empty)     | A fresh genesis at 2026-01-01T00:00:00Z (the default)                          |
| [`genesis()`](../../../reference/devnet.md#genesis) | A genesis file (`{ path }`), or an object devnet writes to a file (`{ json }`) |
| [`state()`](../../../reference/devnet.md#state)     | A saved state: a state file, or an anvil dump                                  |
| [`fork()`](../../../reference/devnet.md#fork)       | A live chain, with a saved state on top when `state` is set                    |

See [Fork a live chain](../02_fork-a-live-chain/index.md) for fork sources.

## Save a chain's state

With the Promise API, `client.dumpState()` returns the chain's state as gzipped JSON in hex. Write its bytes to
a `.json.gz` file:

```ts
// save.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { mkdir, writeFile } from "node:fs/promises"
import { parseEther } from "viem"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))

// anvil's second dev account; its key is public.
await devnet.l1.setBalance({ address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", value: parseEther("42") })
await devnet.l1.mine({ blocks: 3 })

const dump = await devnet.l1.client.dumpState()
await mkdir("state", { recursive: true })
await writeFile("state/l1.json.gz", Buffer.from(dump.slice(2), "hex"))
```

The dump holds every account's code, storage, balance and nonce, the head block and the transaction history.

## Start a chain from a saved state

Pass the file to `state()` as the chain's source:

```ts
// load.ts
import { createDevnet, defineDevnet, ethereum, state } from "devnet"

await using devnet = await createDevnet(
  defineDevnet({ chains: { l1: ethereum({ source: state("state/l1.json.gz") }) } })
)

console.log(await devnet.l1.client.getBalance({ address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" }))
console.log(await devnet.l1.client.getBlockNumber())
await devnet.l1.mine()
console.log((await devnet.l1.client.getBlock()).timestamp)
```

```text
42000000000000000000n
3n
1767225648n
```

The chain keeps the head's number and timestamp, and the next block follows at the chain's interval: block 4 is
at genesis plus four 12-second intervals. `genesisTimestamp`, on the devnet or in `anvil.chain`, does not apply to a
chain started from a state. For another time, write the state again at that time, or move the clock after the start.

A slim state keeps the head but not the blocks before it. The `safe` and `finalized` tags still resolve, to the
head, because devnet starts anvil with `slotsInAnEpoch: 0`. See
[devnet's defaults](../01_declare-chains/index.md#know-devnets-defaults).

anvil reads plain JSON only, so devnet decompresses a `.json.gz` file before the start. A plain `.json` file can
also be written back: `state(path, { persist: "loadAndDump" })` dumps the state to the same file when the chain
stops, and `{ persist: { interval: Seconds(30) } }` also dumps it every 30 seconds. A `.json.gz` file can only
be loaded.

To add a dump to a running chain instead, call `client.loadState({ state: dump })`. It loads on top of the
chain's current state.

## Write a state file

A **state file** is a slim dump in canonical form, written by [`StateFile`](../../../reference/effect/StateFile.md)
from `devnet/effect`. It is the format to commit, cache or share:

- It keeps every account's code, storage, balance and nonce, and the head, without the block and transaction history.
  That is the **slim** kind (`"accounts"`); `{ kind: "full" }` keeps the history.
- The same state always gives the same bytes, so a file can be cached by its hash.
- A manifest next to it names the anvil, the chain, the hardfork, the head and the hash of its contents.
- Both files are written atomically: a reader that sees the manifest sees a complete file.

```ts
// save-state-file.ts
import { Chain, Devnet, StateFile } from "devnet/effect"
import { Effect } from "effect"
import { parseEther } from "viem"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }) {}

export const save = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  yield* l1.setBalance({ address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", value: parseEther("42") })
  yield* l1.mine({ blocks: 3 })

  const dumped = yield* StateFile.dump(l1)
  const file = yield* StateFile.write(dumped, { directory: "state", name: "l1" })
  return file.manifest
})
```

`StateFile.write` writes `state/l1.state.json.gz` and `state/l1.state.manifest.json`. The manifest reads:

```json
{
  "format": 1,
  "kind": "accounts",
  "devnet": "0.0.0",
  "anvil": { "version": "1.10.1", "commit": "7c15a1dd0ca75f2b4d6d7961ac55aacbe5cf6378" },
  "chain": { "id": 31337, "family": "ethereum", "hardfork": "ethereum:bpo2" },
  "fork": null,
  "head": { "number": "3", "timestamp": "1767225636", "baseFeePerGas": "0" },
  "accounts": 15,
  "sha256": "fb01f0967bdac62a497e440385a2f01eb7b3f1bf93e389da6466739c06c5ac0c",
  "bytes": 5223,
  "modules": {}
}
```

A chain starts from a state file like any saved state: `ethereum({ source: state("state/l1.state.json.gz") })`.
Slim files keep Tempo state too: fee-token balances, users' fee tokens and access keys.

## Check a state file before you load it

`StateFile.read` checks the file against the manifest's hash. `StateFile.validate` checks that it fits the chain
you load it into, and `StateFile.load` loads it into a running chain, on top of its current state:

```ts
// load-state-file.ts
import { Chain, Devnet, StateFile } from "devnet/effect"
import { Effect } from "effect"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }) {}

export const load = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  const file = yield* StateFile.read("state/l1.state.json.gz")
  yield* StateFile.validate(file, { chainId: l1.chainId, family: l1.family, hardfork: l1.hardfork, anvil: "1.10.1" })
  yield* StateFile.load(file, l1)
})
```

`validate` refuses a file written for another chain id, family or hardfork, or by an anvil of another major
version or a later minor one. A file from an earlier minor version loads, with a warning. Each refusal is a
`StateInvalid` error whose `field` says what failed.

## Return to the baseline

You rarely need a state file to undo a test. A devnet takes a **baseline** snapshot once its chains and modules
are ready, and `devnet.reset()` returns every chain to it in a few milliseconds:

```ts
// reset.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { parseEther } from "viem"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
const address = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"

await devnet.l1.setBalance({ address, value: parseEther("1") })
await devnet.reset()
console.log(await devnet.l1.client.getBalance({ address }))
```

```text
10000000000000000000000n
```

State files carry the baseline between processes: an isolated devnet, such as a test file's private one, starts
each chain from the baseline's state file instead of running setup again. See [Isolation and snapshots](../../02_testing/05_isolation-and-snapshots/index.md).

## Common errors

### `StateInvalid` with field `integrity`

The state file does not match its manifest's hash: it was edited, truncated or replaced after it was written.
Write it again from the chain.

### `StateInvalid` with field `chain` or `version`

The file was written for another chain id, family or hardfork, or by an anvil this one may not load. Load it
into a chain declared like the one that wrote it, or write it again with the anvil you run.

### `StateInvalid` with field `manifest`

`StateFile.read` found no manifest next to the file, or one it cannot decode. Keep `<name>.state.manifest.json`
next to `<name>.state.json.gz`.

### `InvalidConfig` at `source.state`

A `.json.gz` state was declared with `persist: "loadAndDump"` or an interval, but anvil writes dumps as plain
JSON. Use a `.json` path to persist, or load the `.json.gz` file only.

### `InvalidConfig` at `anvil.state`

The chain's source already loads a state, and `anvil.state` names another one. Set the state through the source
only.

## Related guides

- [Cache module state](../../08_modules/04_cache-module-state/index.md): setup modules store their results as state files.
- [Fork a live chain](../02_fork-a-live-chain/index.md)
- [Isolation and snapshots](../../02_testing/05_isolation-and-snapshots/index.md)
- [`StateFile` reference](../../../reference/effect/StateFile.md)
