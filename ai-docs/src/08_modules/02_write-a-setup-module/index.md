# Writing a setup module

Use a setup module to give every test the same deployment. The module can expose a typed contract on the chain
handle so callers do not need to look up the address or repeat the ABI.

Keep the cached output serializable. Build the client for a running chain from that output when a worker
attaches.

## Before you start

- Node 22.19 or later and anvil 1.10.1: see [Installation](../../01_devnet/01_installation/index.md).
- A Foundry project built with `forge build`, so `out/` holds the artifacts. Hardhat 3 artifacts work too.
- A declaration: see [Declarations and chains](../../01_devnet/04_declarations-and-chains/index.md).

## Pin the contract's ABI

Keep the ABI with the module. A consumer can then call the deployed contract without importing the build
artifact or reconstructing a viem contract.

A pinned ABI types the deployed contract, so `read` and `write` are checked against it. Copy the ABI from
`out/Vault.sol/Vault.json` into a module, `as const`:

```ts
// src/vaultAbi.ts
export const vaultAbi = [
  {
    type: "constructor",
    inputs: [{ name: "asset_", type: "address" }, { name: "owner_", type: "address" }],
    stateMutability: "nonpayable"
  },
  { type: "function", name: "asset", inputs: [], outputs: [{ name: "", type: "address" }], stateMutability: "view" },
  {
    type: "function",
    name: "deposit",
    inputs: [{ name: "amount", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable"
  },
  { type: "function", name: "owner", inputs: [], outputs: [{ name: "", type: "address" }], stateMutability: "view" },
  {
    type: "function",
    name: "totalAssets",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view"
  }
] as const
```

In setup, the pinned ABI only types the contract: `ctx.artifact` deploys the file's bytecode and does not
compare the two ABIs. Update the pinned ABI whenever the contract's interface changes.

## Declare the module

[`module`](../../../reference/promise/module.md#module) takes a name, the chains it runs on, a `setup` that prepares
each chain and returns data, and an optional `expose` that turns the data into helpers:

```ts
// devnet.config.ts
import { defineDevnet, ethereum, module } from "devnet"
import { tokens } from "devnet/modules/tokens"
import { parseUnits } from "viem"
import { vaultAbi } from "./src/vaultAbi.ts"

const usdc = tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } })

export const vault = module({
  name: "vault",
  chains: ["l1"],
  dependsOn: [usdc],
  setup: async (ctx) => {
    const artifact = await ctx.artifact.foundry({ contract: "Vault", abi: vaultAbi })
    const owner = ctx.accounts.dev[0]!.address
    const vault = await ctx.deploy({ label: "Vault", artifact, args: [ctx.modules.tokens.USDC.address, owner] })
    ctx.log(`Vault at ${vault.address}`)
    return { vault, minDeposit: parseUnits("10", 6) }
  },
  expose: (_ctx, data) => ({
    totalAssets: () => data.vault.read.totalAssets()
  })
})

export default defineDevnet({ chains: { l1: ethereum() }, modules: [usdc, vault] })
```

`setup` runs once per chain, before the devnet takes its **baseline**, so every test starts with the vault
deployed.

`ctx.deploy` uses CREATE2 with a salt from the module's name and the label. The address depends only on the
module, the label, the code and the constructor arguments, so adding another module never moves it.

Under CREATE2, `msg.sender` in a constructor is the CREATE2 factory. Pass owners explicitly, as the example does
with the first dev account, which also signs for the chain's client.

## Use the outputs

The module's data and helpers appear at `devnet.<chain>.<module name>`, and every labelled contract at
`devnet.<chain>.contracts.<label>`:

```ts
// scripts/vault.ts
import { createDevnet } from "devnet"
import Local from "../devnet.config.ts"

await using devnet = await createDevnet(Local, { logLevel: "info" })

console.log(devnet.l1.contracts.Vault.address)
console.log(devnet.l1.vault.minDeposit)
console.log(await devnet.l1.vault.totalAssets())
console.log(await devnet.l1.contracts.Vault.read.owner())
```

Output of the first run:

```text
[05:30:39.743] INFO (#52): Vault at 0x2EBfC3111b77Fe80ab6B0C8426d0013c559E4C03 { module: 'vault' }
0x2EBfC3111b77Fe80ab6B0C8426d0013c559E4C03
10000000n
0n
0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
```

The second run prints the same values without the `Vault at` line: setup did not run, and the chain started from
the cached state. See [Cache module state](../04_cache-module-state/index.md).

Each `ContractRef` in the data becomes a viem contract bound to the chain's client, so `read` and `write` need
no `address`, `abi` or `account`. A helper takes precedence over a data field of the same name.

## Return data that can be cached

`setup` returns JSON-safe data: strings, numbers, booleans, `null`, bigints, arrays, plain objects and contract
references. The data is stored with the chain's state and sent to test workers.

A function, a `Date`, a `Map` or a class instance is a type error that names its path: `devnet: setup of module
"vault" returns a non-serializable value at data.createdAt`. Return `createdAt: Number(await ctx.clock.now())`
instead.

## Use the setup context

| Member                        | What it does                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------- |
| `deploy`                      | Deploys by CREATE2 (`salt: "none"` deploys by CREATE from `account` or `accounts.deployer`) |
| `write`, `send`               | Sends a transaction, from the module's deployer by default, and waits for the receipt       |
| `etch`                        | Writes runtime code at a fixed address, for canonical singletons                            |
| `at`                          | Adopts a contract that already has code, such as one on a fork                              |
| `artifact.foundry`, `hardhat` | Loads an artifact from `out/` or `artifacts/`; the file is part of the cache key            |
| `readFile`                    | Reads a file; its hash is part of the cache key                                             |
| `input`                       | Records a value setup depends on in the cache key                                           |
| `accounts`                    | `deployer` (the module's own funded key), `dev` (the chain's dev accounts), `derive(label)` |
| `clock`                       | `now()` and `advance(duration)` on this chain's time                                        |
| `modules`                     | The outputs of the modules in `dependsOn`, on this chain                                    |
| `chain`, `client`, `log`      | The chain's name, id and family; its viem client; a log line tagged with the module         |

Sends from one sender are serialised, so `Promise.all` in a setup never races a nonce. Setup runs with automine
on, and the chain's mining mode is restored afterwards. The full types are
[`ModuleContext`](../../../reference/promise/module.md#modulecontext).

## Depend on another module

`dependsOn` lists the modules whose outputs setup reads: `ctx.modules.tokens.USDC` in the vault example. A
dependency runs first on every chain the two share, and its layer is part of the dependent's cache key.

Mark a dependency that may be missing with `optional(ref)`. On a chain where it is not enabled,
`ctx.modules.<name>` is `undefined`.

## Key the cache on what setup reads

The cache key includes the module's name, its `version` and its inputs. An inline module without `version` uses
the text of `setup`, so editing `setup` rebuilds the module and the ones after it.

Files read through `ctx.artifact` and `ctx.readFile` are hashed and checked again on every run. Declare other
inputs on the module, so the key changes before setup runs:

```ts
// src/feeModule.ts
import { module } from "devnet"

export const fees = module({
  name: "fees",
  version: "2",
  chains: ["l1"],
  inputs: {
    schedule: { path: "config/fees.json" },
    feeBps: { value: Number(process.env.FEE_BPS ?? "30") }
  },
  setup: async (ctx) => {
    const schedule = new TextDecoder().decode(await ctx.readFile("config/fees.json"))
    return { schedule, feeBps: Number(process.env.FEE_BPS ?? "30") }
  }
})
```

An input is an artifact (`{ abi, bytecode }`), a file (`{ path }`), a directory (`{ directory, include }`) or a
value (`{ value }`). A directory is hashed by the path and contents of every file its `include` globs match (all of
its files without `include`), listed again on every run, so a new or edited file rebuilds the module.

> [!WARNING]
> **The text of `setup` does not include the functions it calls.** After editing a helper that setup calls, bump
> `version`, or the cache keeps serving the state the old helper built. Or declare the helpers' folder as an input,
> so no forgotten file serves a stale layer: `inputs: { src: { directory: "test/devnet", include: ["**/*.ts"] } }`.

## Make the module reusable

[`defineModule`](../../../reference/promise/module.md#definemodule) turns a module into a factory for a package or a
shared config. Its `options` are a Schema, decoded where the factory is called:

```ts
// src/vaultModule.ts
import { defineModule } from "devnet"
import { tokens } from "devnet/modules/tokens"
import { Schema } from "effect"
import { vaultAbi } from "./vaultAbi.ts"

export const vault = defineModule({
  name: "vault",
  identifier: "my-app/vault",
  version: "1.0.0",
  options: Schema.Struct({ asset: Schema.String }),
  dependsOn: [tokens.ref],
  setup: async (ctx, options) => {
    const asset = ctx.modules.tokens[options.asset]
    if (asset === undefined) throw new Error(`the tokens module has no ${options.asset}`)
    const artifact = await ctx.artifact.foundry({ contract: "Vault", abi: vaultAbi })
    const owner = ctx.accounts.dev[0]!.address
    return { vault: await ctx.deploy({ label: "Vault", artifact, args: [asset.address, owner] }) }
  }
})
```

```ts
// devnet.shared.ts
import { defineDevnet, ethereum } from "devnet"
import { tokens } from "devnet/modules/tokens"
import { vault } from "./src/vaultModule.ts"

export default defineDevnet({
  chains: { l1: ethereum(), app: ethereum() },
  modules: [
    tokens({ chains: ["l1", "app"], tokens: { USDC: { decimals: 6 } } }),
    vault({ chains: ["app"], asset: "USDC" })
  ]
})
```

`identifier` names the definition globally, and `version` replaces the hash of `setup` in the cache key: publish
a new version whenever setup changes. Another module names this one with `vault.ref` in its `dependsOn`.

## Name the data of a published module

A package that publishes a module or a declaration ships a `.d.ts` with the type of each export. TypeScript writes
an inferred `ContractRef` with its whole ABI, at every place the module's type appears: a few contracts with
large ABIs can make the file megabytes long. Name the data in an interface and annotate `setup` with it, so the
declaration refers to the interface instead:

```ts
// src/publishedVault.ts
import { defineModule } from "devnet"
import type { ContractRef } from "devnet/effect"
import { tokens } from "devnet/modules/tokens"
import { Schema } from "effect"
import { vaultAbi } from "./vaultAbi.ts"

export interface VaultData {
  readonly vault: ContractRef.ContractRef<typeof vaultAbi, "Vault">
}

export const vault = defineModule({
  name: "vault",
  identifier: "my-app/vault",
  version: "1.0.0",
  options: Schema.Struct({ asset: Schema.String }),
  dependsOn: [tokens.ref],
  setup: async (ctx, options): Promise<VaultData> => {
    const asset = ctx.modules.tokens[options.asset]
    if (asset === undefined) throw new Error(`the tokens module has no ${options.asset}`)
    const artifact = await ctx.artifact.foundry({ contract: "Vault", abi: vaultAbi })
    const owner = ctx.accounts.dev[0]!.address
    return { vault: await ctx.deploy({ label: "Vault", artifact, args: [asset.address, owner] }) }
  }
})
```

The emitted type of `vault` is then `Factory<"vault", { readonly asset: string }, VaultData, …>`. With `SetupModule.define`, annotate the
effect: `setup: (ctx): Effect.Effect<VaultData, DevnetError> => …`.

## Using Effect

[`SetupModule.make`](../../../reference/effect/SetupModule.md#make) takes the same fields, with an effect as `setup`:

```ts
// devnet.effect.ts
import { Chain, Devnet, SetupModule } from "devnet/effect"
import { tokens } from "devnet/modules/tokens"
import { Effect } from "effect"
import { vaultAbi } from "./src/vaultAbi.ts"

const usdc = tokens({ chains: ["l1"], tokens: { USDC: { decimals: 6 } } })

const vault = SetupModule.make({
  name: "vault",
  chains: ["l1"],
  dependsOn: [usdc],
  setup: (ctx) =>
    Effect.gen(function*() {
      const artifact = yield* ctx.artifact.foundry({ contract: "Vault", abi: vaultAbi })
      const owner = ctx.accounts.dev[0]!.address
      const vault = yield* ctx.deploy({ label: "Vault", artifact, args: [ctx.modules.tokens.USDC.address, owner] })
      return { vault }
    }),
  expose: (_ctx, data) => ({ totalAssets: () => data.vault.read.totalAssets() })
})

export class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }).enable(usdc, vault) {}
```

A helper keeps the kind of value it returns, on both handles and in a dependent's `ctx.modules`:

| `expose` helper returns   | Effect handle                           | Promise handle         |
| ------------------------- | --------------------------------------- | ---------------------- |
| a plain value (selectors) | the value, unchanged                    | the value, unchanged   |
| a Promise                 | an effect; a rejection is `DevnetError` | the Promise            |
| an effect                 | the effect                              | a Promise that runs it |

So a selector such as `where(tags)` returns an array everywhere. Every helper runs when it is called, which is the
only way to tell a selector from an async helper: an effect built from a Promise helper waits for work already
started, and running it again does not repeat it. Return an effect from a helper that must start when its effect
runs (and on each retry). `setup`'s
failures keep their type as the cause of `ModuleFailed`, and its requirements join the devnet layer's.
`SetupModule.define` is the reusable form; its optional `start` runs a process next to the chains, as a [process module](../03_write-a-process-module/index.md) does.

## Configuration options

| Option      | Meaning                                                                          |
| ----------- | -------------------------------------------------------------------------------- |
| `name`      | The key on the chain handle (`devnet.l1.vault`); unique in a devnet              |
| `chains`    | The chains setup runs on, and whose handles get the outputs                      |
| `setup`     | Prepares one chain and returns its data; a Promise or an Effect                  |
| `expose`    | Turns the data into helpers; runs in every process, so it reads and never writes |
| `dependsOn` | Modules whose outputs setup reads, as modules or `ref`s                          |
| `version`   | Part of the cache key; defaults to a hash of `setup`'s text for an inline module |
| `inputs`    | Files, directories, values and artifacts the cache key includes                  |

`vault.on("app")` retargets a module. To enable one module twice, with other options or on other chains, rename the
second with `as`:

```ts
import { defineDevnet, ethereum, opStack } from "devnet"
import { canonical } from "devnet/modules/canonical"

export const devnet = defineDevnet({
  chains: { l1: ethereum(), base: opStack({ parent: "l1" }), op: opStack({ parent: "l1" }) },
  modules: [
    canonical({ chains: ["l1", "base"], include: ["multicall3", "permit2"] }),
    canonical({ chains: ["op"], include: ["multicall3"] }).as("canonicalLite")
  ]
})
```

Each copy is its own module: its outputs sit under its name (`devnet.op.canonicalLite`), its cache layer is keyed by
its name and options, and its deployer key comes from its name, so its CREATE2 addresses differ from the first's.
A dependent names one of them in `dependsOn`; to use whichever a chain has, list both with `optional`. Two copies on
one chain cannot export the same contract label.
See [`devnet/promise/module`](../../../reference/promise/module.md) for the rest.

## Common errors

### `ModuleFailed` during setup

Setup threw or rejected on the chain the message names. The error's `cause` holds the original failure, such as
a `ContractReverted` reason with the decoded revert.

### `DeployFailed`: the address already has code

Two deploys in one module share a label, or a fork already has code at the CREATE2 address. Give each deploy its
own label, pass another `salt`, or adopt the existing contract with `ctx.at`.

### `ArtifactInvalid`

The artifact file is missing or is not a Foundry or Hardhat artifact. Run `forge build`, and start devnet from
the project root: `out` is relative to the working directory.

### The owner of a deployed contract is an unknown address

The constructor stored `msg.sender`, which is the CREATE2 factory. Pass the owner as a constructor argument, or
deploy with `salt: "none"` so `ctx.accounts.deployer` is the sender. To make another key the sender, pass it as
`account`: `ctx.deploy({ label: "ledger", artifact: Ledger, salt: "none", account: yield* ctx.accounts.derive("owner") })`.

### A setup change does not take effect

The module has a `version`, or the change is in a function setup calls. Bump `version`. See [Cache module state](../04_cache-module-state/index.md).

## Related guides

- [Cache module state](../04_cache-module-state/index.md)
- [Write a process module](../03_write-a-process-module/index.md)
- [Modules](../01_modules/index.md)
- [examples/custom-module](https://github.com/envoy1084/devnet/tree/main/examples/custom-module)
