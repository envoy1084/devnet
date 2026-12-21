# devnet

Local blockchain environments for viem: the Promise API.

Declare a devnet once with `defineDevnet` (chains by name, modules), start it with `createDevnet`, and use its
chains' plain viem clients. The package root is the runtime boundary: it runs the Effect core behind Promises, so
nothing here needs Effect. The same API, as effects and layers, lives under `devnet/effect`.

**Example** (A devnet for one test)

```ts
import { createDevnet, defineDevnet, ethereum, opStack } from "devnet"

const Local = defineDevnet({ chains: { l1: ethereum(), op: opStack({ parent: "l1" }) } })

await using devnet = await createDevnet(Local)
await devnet.op.client.getBlockNumber()
```

```ts
import { … } from "devnet"
```

Since 0.0.1. Stability: unstable.

[API reference](README.md) · [Guides](../README.md) · [Chains](#chains) · [Combinators](#combinators) · [Constructors](#constructors) · [Errors](#errors) · [Guards](#guards) · [Models](#models) · [Sources](#sources) · [Units](#units) · [Viem](#viem)

Also exports everything from [`devnet/effect/DevnetError`](effect/DevnetError.md).

## Chains

### base

Since 0.0.1. Stability: unstable.

Declares a Base chain, settling on `parent`.

```ts
declare function base<const Id extends number = number, const Parent extends string | undefined = undefined>(
  options?: ChildChainOptions<Id, Parent>
): Declaration<"base", Id, Parent>
```

Re-exported from [`devnet/effect/Chain`](effect/Chain.md#base).

### celo

Since 0.0.1. Stability: unstable.

Declares a Celo chain.

```ts
declare function celo<const Id extends number = number>(options?: ChainOptions<Id>): Declaration<"celo", Id, undefined>
```

Re-exported from [`devnet/effect/Chain`](effect/Chain.md#celo).

### custom

Since 0.0.1. Stability: unstable.

Declares a chain of a custom family, or of Ethereum's rules with another viem chain.

```ts
declare const custom: <const Id extends number = number>(
  options?: ChainOptions<Id> & { readonly family?: Family.Any | undefined }
) => Declaration<"custom", Id, undefined>
```

Re-exported from [`devnet/effect/Chain`](effect/Chain.md#custom).

### ethereum

Since 0.0.1. Stability: unstable.

Declares an Ethereum chain: the family's default chain id unless another chain uses it, mainnet's hardfork, an
empty genesis at a pinned time.

```ts
declare function ethereum<const Id extends number = number>(
  options?: ChainOptions<Id>
): Declaration<"ethereum", Id, undefined>
```

Re-exported from [`devnet/effect/Chain`](effect/Chain.md#ethereum).

**Example** (A fresh chain and a pinned one)

```ts
import { Chain } from "devnet/effect"

Chain.ethereum()
Chain.ethereum({ chainId: 1337, hardfork: "prague" })
```

### monad

Since 0.0.1. Stability: unstable.

Declares a Monad chain.

```ts
declare function monad<const Id extends number = number>(
  options?: ChainOptions<Id>
): Declaration<"monad", Id, undefined>
```

Re-exported from [`devnet/effect/Chain`](effect/Chain.md#monad).

### opStack

Since 0.0.1. Stability: unstable.

Declares an OP Stack chain, settling on `parent`, an Ethereum chain of the same devnet.

```ts
declare function opStack<const Id extends number = number, const Parent extends string | undefined = undefined>(
  options?: ChildChainOptions<Id, Parent>
): Declaration<"opStack", Id, Parent>
```

Re-exported from [`devnet/effect/Chain`](effect/Chain.md#opstack).

### preset

Since 0.0.1. Stability: unstable.

Declares a real chain from a preset: its chain id, pinned hardfork and viem chain.

```ts
declare const preset: {
  <const P extends Preset<Family.Any, true>, const Parent extends string | undefined = undefined>(
    preset: P,
    options: PresetOptions<P, Parent>
  ): Declaration<P["family"]["name"] & FamilyName, P["chainId"], Parent>
  <const P extends Preset<Family.Any, false>, const Parent extends string | undefined = undefined>(
    preset: P,
    options?: PresetOptions<P, Parent>
  ): Declaration<P["family"]["name"] & FamilyName, P["chainId"], Parent>
}
```

Re-exported from [`devnet/effect/Chain`](effect/Chain.md#preset).

### presets

Since 0.0.1. Stability: unstable.

The chains devnet knows by name (Unichain, Ink, …), to pass to `preset`.

```ts
const presets = {
  unichain: preset({
    name: "unichain",
    family: opStack,
    hardfork: "karst",
    viemChain: chains.unichain,
    source:
      "https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/configs/mainnet/unichain.toml"
  }),
  ink: preset({
    name: "ink",
    family: opStack,
    hardfork: "karst",
    viemChain: chains.ink,
    source: "https://github.com/ethereum-optimism/superchain-registry/blob/main/superchain/configs/mainnet/ink.toml"
  }),
  worldchain: preset({
    name: "worldchain",
    family: opStack,
    hardfork: "karst",
// … 69 more lines
```

Re-exported from [`devnet/effect/Family`](effect/Family.md#presets).

### tempo

Since 0.0.1. Stability: unstable.

Declares a Tempo chain.

```ts
declare function tempo<const Id extends number = number>(
  options?: ChainOptions<Id> & { readonly feeToken?: Address | undefined }
): Declaration<"tempo", Id, undefined>
```

Re-exported from [`devnet/effect/Chain`](effect/Chain.md#tempo).

## Combinators

### optional

Since 0.0.1. Stability: unstable.

Marks a dependency as optional: `ctx.modules.<name>` is `undefined` where it is not enabled.

```ts
declare function optional<R extends Ref>(ref: R): R & { readonly optional: true }
```

Re-exported from [`devnet/effect/SetupModule`](effect/SetupModule.md#optional).

## Constructors

### attachDevnet

Since 0.0.1. Stability: unstable.

Uses a devnet another process started (`devnet up`, a test runner's global setup), from its manifest.

```ts
declare const attachDevnet: <D extends Devnet.Any>(
  devnet: D,
  manifest: Manifest,
  options?: Omit<OpenOptions, "handleSignals">
) => Promise<DevnetHandle<D>>
```

### createDevnet

Since 0.0.1. Stability: unstable.

Starts a devnet and returns its handle once every chain and module is ready.

```ts
declare const createDevnet: <D extends Devnet.Any>(
  devnet: D & NoRequirements<D>,
  options?: CreateDevnetOptions
) => Promise<DevnetHandle<D>>
```

Re-exported from [`devnet/promise/createDevnet`](promise/createDevnet.md#createdevnet).

**Example** (A devnet for one test)

```ts
import { createDevnet, defineDevnet, ethereum } from "devnet"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
await devnet.l1.setBalance({ address: "0x…", value: 10n ** 18n })
```

### defineDevnet

Since 0.0.1. Stability: unstable.

Declares a devnet from a record: `id` (`"devnet"` by default), `chains` by name, `modules`, `anvil`, `accounts`
and `genesisTimestamp` (`"now"` starts every fresh chain at the wall clock).

**Details**

Chain names become members of the handle (`devnet.l1`), so names the handle uses (`stop`, `then`, `chains`, …)
are type errors, as are an undeclared `parent` and a module on an undeclared chain. A declaration built at run
time throws `DeclarationError` with the same message. It is the same value as the Effect builder's.

```ts
declare function defineDevnet<
  const Chains extends ChainRecord,
  const Id extends string = "devnet",
  const Ms extends ReadonlyArray<AnyModule> = readonly []
>(
  config: {
    readonly id?: Id | undefined
    readonly chains: Chains & CheckChains<Chains, {}, Chains>
    readonly modules?: (Ms & CheckModules<Chains, Ms[number], Ms>) | undefined
    readonly anvil?: DevnetOptions["anvil"]
    readonly accounts?: DevnetOptions["accounts"]
    readonly genesisTimestamp?: DevnetOptions["genesisTimestamp"]
    readonly cache?: DevnetOptions["cache"]
  }
): Devnet<Id, Chains, Ms[number]>
```

Re-exported from [`devnet/effect/Devnet`](effect/Devnet.md#define).

**Example** (The record form equals the Effect builder)

```ts
import { defineDevnet, ethereum, opStack } from "devnet"
import { Chain, Devnet } from "devnet/effect"

const record = defineDevnet({ id: "local", chains: { l1: ethereum(), op: opStack({ parent: "l1" }) } })
const builder = Devnet.make("local").add({ l1: Chain.ethereum() }).add({ op: Chain.opStack({ parent: "l1" }) })

Devnet.fingerprint(record) === Devnet.fingerprint(builder) // => true
```

### defineModule

Since 0.0.1. Stability: unstable.

Defines a reusable setup module: a factory taking its options and chains.

```ts
declare function defineModule<
  const Name extends string,
  Options = {},
  OptionsInput = Options,
  const Deps extends ReadonlyArray<AnyModuleRef> = readonly [],
  Data = {},
  Api = {},
  E = never,
  R = never
>(
  spec: {
    readonly name: Name
    readonly identifier: string
    readonly version: string
    readonly options?: Codec<Options, OptionsInput> | undefined
    readonly dependsOn?: Deps | undefined
    readonly inputs?: Readonly<Record<string, Input>> | undefined
    readonly setup: (ctx: ModuleContext<OutputsOf<Deps>>, options: Options) => SetupResult<Data, Name, E, R>
    readonly expose?:
      | ((ctx: ExposeContext<OutputsOf<Deps>>, data: Rehydrate<Data>, options: Options) => Api)
      | undefined
  }
): Factory<Name, OptionsInput, Data, Api, RequiredNames<Deps>, E, R>
```

Re-exported from [`devnet/promise/module`](promise/module.md#definemodule).

**Example** (Options decoded where the module is enabled)

```ts
import { defineModule } from "devnet"
import { Schema } from "effect"

const token = defineModule({
  name: "token",
  identifier: "example/token",
  version: "1.0.0",
  options: Schema.Struct({ symbol: Schema.String }),
  setup: async (_ctx, options) => ({ symbol: options.symbol })
})

token({ chains: ["l1"], symbol: "USDC" }).name // => "token"
token.ref.name // => "token"
```

### module

Since 0.0.1. Stability: unstable.

Declares a setup module: `setup` prepares each of its chains once, `expose` gives typed helpers.

```ts
declare function module<
  const Name extends string,
  const Chains extends string,
  const Deps extends ReadonlyArray<AnyModuleRef> = readonly [],
  Data = {},
  Api = {},
  E = never,
  R = never
>(
  spec: {
    readonly name: Name
    readonly version?: string | undefined
    readonly chains: ReadonlyArray<Chains>
    readonly dependsOn?: Deps | undefined
    readonly inputs?: Readonly<Record<string, Input>> | undefined
    readonly setup: (ctx: ModuleContext<OutputsOf<Deps>>) => SetupResult<Data, Name, E, R>
    readonly expose?: ((ctx: ExposeContext<OutputsOf<Deps>>, data: Rehydrate<Data>) => Api) | undefined
  }
): SetupModule<Name, Data, Api, RequiredNames<Deps>, Chains, E, R>
```

Re-exported from [`devnet/promise/module`](promise/module.md#module).

**Example** (Deploy a token, expose a helper)

```ts
import { module } from "devnet"

const tokens = module({
  name: "tokens",
  chains: ["l1"],
  setup: async (ctx) => ({ usdc: await ctx.deploy({ label: "USDC", artifact: Token }) }),
  expose: (ctx, data) => ({ supply: () => data.usdc.read.totalSupply() })
})
```

### withChainIds

Since 0.0.1. Stability: unstable.

Derives a declaration that runs some chains on other chain ids, with the same chains, modules and options (or
another `cache`).

**Details**

The result has its own identifier (`id`, by default the original's with the new ids, such as `local@l1-1`), so its
Vitest slots, cached layers and dev accounts derived by label are its own. Chains not named keep their ids; two
chains on one id throw `DeclarationError`. `cache` replaces the original's, such as `{ kind: "full" }` for an
indexer that needs block history.

```ts
declare const withChainIds: {
  <const ChainIds extends Readonly<Record<string, number>>, const Id extends string = never>(
    chainIds: ChainIds,
    options?: { readonly id?: Id | undefined; readonly cache?: Options["cache"] } | undefined
  ): <D extends Devnet.Any>(
    self:
      & D
      & (keyof ChainIds extends ChainNames<D> ? unknown : never)
  ) => WithChainIds<D, ChainIds, [Id] extends [never] ? DerivedIdentifier<IdOf<D>, ChainIds> : Id>
  <
    D extends Devnet.Any,
    const ChainIds extends { readonly [K in ChainNames<D>]?: number },
    const Id extends string = never
  >(
    self: D,
    chainIds: ChainIds & { readonly [K in Exclude<keyof ChainIds, ChainNames<D>>]: never },
    options?: { readonly id?: Id | undefined; readonly cache?: Options["cache"] } | undefined
  ): WithChainIds<D, ChainIds, [Id] extends [never] ? DerivedIdentifier<IdOf<D>, ChainIds> : Id>
}
```

Re-exported from [`devnet/effect/Devnet`](effect/Devnet.md#withchainids).

**Example** (A copy on chain id 1)

```ts
import { defineDevnet, ethereum, withChainIds } from "devnet"

const Local = defineDevnet({ id: "local", chains: { l1: ethereum() } })
const OnMainnetId = withChainIds(Local, { l1: 1 })

OnMainnetId.identifier // => "local@l1-1"
OnMainnetId.chains.l1.chainId // => 1
withChainIds(Local, { l1: 1 }, { cache: { kind: "full" } }).options.cache // => { kind: "full" }
```

## Errors

### DeclarationError

Since 0.0.1. Stability: unstable.

A declaration that breaks a naming, parent or module rule, thrown when it is built.

```ts
const DeclarationError = DeclarationErrorClass
```

Re-exported from [`devnet/effect/Devnet`](effect/Devnet.md#declarationerror).

## Guards

### isContractRef

Since 0.0.1. Stability: unstable.

Checks whether a value is a contract reference.

```ts
declare function isContractRef(u: unknown): u is ContractRef
```

Re-exported from [`devnet/effect/ContractRef`](effect/ContractRef.md#iscontractref).

## Models

### CallOptions

Since 0.0.1. Stability: unstable.

The trailing options of every async member (`{ signal }`).

```ts
interface CallOptions {
  readonly signal?: AbortSignal | undefined
}
```

Re-exported from [`devnet/promise/types`](promise/types.md#calloptions).

### ChainDeclaration

Since 0.0.1. Stability: unstable.

A chain declaration.

```ts
interface Declaration<
  F extends ChainConfig.FamilyName = ChainConfig.FamilyName,
  Id extends number = number,
  Parent extends string | undefined = string | undefined
> {
  readonly [ChainConfig.TypeId]: typeof ChainConfig.TypeId
  readonly family: F
  readonly chainId: Id | undefined
  readonly parent: Parent
  readonly definition: Family.Family.Any
  readonly hardfork: string
  readonly source: Source.Source
  readonly anvil: AnvilOptions
  readonly timestampInterval: number | "wall-clock"
  readonly viemChain: ViemChain
  readonly caveats: ReadonlyArray<Family.Caveat>
  readonly forkOnly: boolean
  readonly backend: Backend.Ref | undefined
  readonly l1Contracts: OpL1Contracts | undefined
  readonly viemContracts: Readonly<Record<string, { readonly address: Address }>> | undefined
}
```

Re-exported from [`devnet/effect/Chain`](effect/Chain.md#declaration).

**Members**

- `chainId`: `undefined` until the devnet assigns one, or for a fork, which keeps the upstream chain's id.
- `hardfork`: A hardfork of the family, an alias, or `"mainnet"`.
- `timestampInterval`: Seconds between block timestamps, or `"wall-clock"`.
- `viemChain`: The viem chain the client starts from.
- `caveats`: What anvil does not emulate: the family's, and a preset's own.
- `forkOnly`: A preset anvil cannot start from genesis: the declaration needs a fork source.
- `backend`: The backend that runs the chain; none runs it on the default one.
- `l1Contracts`: An OP Stack chain's contracts on its parent, keyed into the viem chain's `contracts` by the parent's id.
- `viemContracts`: Contracts the chain's genesis already holds, added to its viem chain (such as `multicall3`).

### ChainHandle

Since 0.0.1. Stability: unstable.

A chain of a running devnet.

```ts
interface ChainHandle<out Name extends string = string, out Client = DevnetClient> {
  readonly name: Name
  readonly devnet: string
  readonly chainId: number
  readonly family: FamilyName
  readonly hardfork: string
  readonly parent: string | undefined
  readonly chain: ViemChain
  readonly client: Client
  readonly transport: TransportHandle
  readonly rpcUrl: string
  readonly wsUrl: string
  readonly accounts: ReadonlyArray<PrivateKeyAccount>
  readonly logs: (options?: CallOptions) => AsyncIterable<Logs.LogLine>
  readonly status: (options?: CallOptions) => Promise<Chain.Status>
  readonly restart: (options?: CallOptions) => Promise<void>
  readonly use: <A>(
    f: (client: Client, signal: AbortSignal) => PromiseLike<A>,
    options?: CallOptions
  ) => Promise<A>
  readonly mine: (
    params?: { readonly blocks?: number | undefined; readonly interval?: number | undefined },
    options?: CallOptions
  ) => Promise<void>
  readonly setBalance: (
    params: { readonly address: Address; readonly value: bigint },
    options?: CallOptions
  ) => Promise<void>
  readonly impersonate: (
    params: { readonly address: Address; readonly lendEther?: bigint | undefined },
    options?: CallOptions
  ) => Promise<JsonRpcAccount & AsyncDisposable>
  readonly fund: (
    params: {
      readonly address: Address
      readonly ether?: bigint | undefined
      readonly tokens?: Readonly<Record<Address, bigint>> | undefined
      readonly mine?: boolean | undefined
    },
    options?: CallOptions
  ) => Promise<void>
  readonly setAllowance: (
    params: { readonly token: Address; readonly owner: Address; readonly spender: Address; readonly amount: bigint },
    options?: CallOptions
  ) => Promise<void>
  readonly dealErc20: (
    params: { readonly token: Address; readonly to: Address; readonly amount: bigint },
    options?: CallOptions
  ) => Promise<void>
  readonly send: (request: SendParameters, options?: CallOptions) => Promise<SendReturnType>
  readonly simulateAt: <const calls extends ReadonlyArray<unknown>>(
    options: SimulateAtOptions<calls>,
    callOptions?: CallOptions
  ) => Promise<SimulateAtResult<calls>>
  readonly deploy: <const abi extends Abi>(
    parameters: DeployArtifactParameters<abi>,
    options?: CallOptions
  ) => Promise<DeployArtifactReturnType<abi, Client extends ViemClient ? Client : ViemClient>>
  readonly label: (
    parameters: { readonly address: Address; readonly label: string; readonly abi?: Abi | undefined },
// … 7 more lines
```

Re-exported from [`devnet/promise/types`](promise/types.md#chainhandle).

**Members**

- `logs`: The node's log lines: the buffered ones, then new ones, until the devnet stops or `signal` aborts.
- `restart`: Restarts the node on the same port; the client keeps working. Counterpart: `Chain.Handle.restart`.
- `use`: Runs viem calls with a client bound to the call's signal, so aborting stops its requests and polling.
- `mine`: Mines `blocks` blocks (1 by default), `interval` seconds apart (the chain's `timestampInterval` by default).
- `impersonate`: Impersonates an address until the returned account is disposed (`await using`) or the devnet stops. With
  `lendEther`, its balance is topped up meanwhile and set back exactly afterwards.
- `fund`: Funds an address without a transaction: `ether`, and exact `tokens` balances. Counterpart: `Chain.Handle.fund`.
- `setAllowance`: Sets an ERC-20 allowance and checks it.
- `send`: Sends a transaction and returns its receipt; a revert rejects with `ContractReverted` naming the deepest call.
- `simulateAt`: Runs calls as if in the next block at a chosen time, without changing anything.
- `deploy`: Deploys an artifact and registers its label. Counterpart: `Chain.Handle.deploy`.
- `label`: Names an address (with its ABI) for traces, logs and reverts.
- `snapshot`: A snapshot of this chain only. Counterpart: `Chain.Handle.snapshot`.
- `revert`: Reverts this chain to a snapshot; the snapshot stays usable, later ones are dropped.
- `wallet`: An EIP-1193 wallet for `account` on this chain that serves EIP-5792 bundles, atomically with `atomic`.
  Counterpart: `Chain.Handle.wallet`.
- `safeWallet`: Deploys a Safe of `owners` (or attaches to `address`) and serves it as Safe{Wallet} does over WalletConnect.
  Counterpart: `Chain.Handle.safeWallet`.

### Contract

Since 0.0.1. Stability: unstable.

A rehydrated contract: viem's contract instance with its label.

```ts
type Contract<abi extends Abi, label extends string = string> =
  & GetContractReturnType<abi, Clients, Address>
  & { readonly label: label }
```

Re-exported from [`devnet/effect/ContractRef`](effect/ContractRef.md#contract).

### ContractRef

Since 0.0.1. Stability: unstable.

A contract a setup module deployed or adopted: its address, ABI and label.

```ts
interface ContractRef<out abi extends Abi = Abi, out label extends string = string>
  extends Pipeable.Pipeable, Inspectable.Inspectable
{
  readonly [TypeId]: typeof TypeId
  readonly address: Address
  readonly abi: abi
  readonly label: label
  readonly chainId: number
  readonly codeHash: Hash | undefined
}
```

Re-exported from [`devnet/effect/ContractRef`](effect/ContractRef.md#contractref).

**Members**

- `label`: Its name on the chain: the key in `devnet.<chain>.contracts`, and the name revert traces print.
- `codeHash`: `keccak256` of the deployed code, checked when cached state is loaded.

### CreateDevnetOptions

Since 0.0.1. Stability: unstable.

The options of `createDevnet`.

```ts
interface CreateDevnetOptions extends OpenOptions {}
```

Re-exported from [`devnet/promise/createDevnet`](promise/createDevnet.md#createdevnetoptions).

### Devnet

Since 0.0.1. Stability: unstable.

A devnet declaration, as `defineDevnet` returns it.

```ts
interface Devnet<Id extends string, Chains extends ChainRecord = {}, Modules extends AnyModule = never>
  extends Pipeable.Pipeable, Inspectable.Inspectable
{
  new(_: never): {}
  readonly [Declaration.TypeId]: typeof Declaration.TypeId
  readonly identifier: Id
  readonly chains: Chains
  readonly modules: ReadonlyArray<Modules>
  readonly options: Options
  add<const A extends ChainRecord>(
    chains: A & CheckChains<Merge<Chains, A>, Chains, A>
  ): Devnet<Id, Merge<Chains, A>, Modules>
  enable<const A extends ReadonlyArray<AnyModule>>(
    ...modules: A & CheckModules<Chains, Modules | A[number], A, Modules>
  ): Devnet<Id, Chains, Modules | A[number]>
}
```

Re-exported from [`devnet/effect/Devnet`](effect/Devnet.md#devnet-type).

**Members**

- `add`: Adds chains by name.
- `enable`: Enables modules on the declared chains.

### DevnetHandle

Since 0.0.1. Stability: unstable.

The handle of a running devnet.

```ts
type DevnetHandle<D> = Surface.DevnetHandle<D>
```

Re-exported from [`devnet/promise/createDevnet`](promise/createDevnet.md#devnethandle).

### ExposeContext

Since 0.0.1. Stability: unstable.

The context of `expose`.

```ts
type ExposeContext<Modules> = ContextTypes.ExposeContext<Modules>
```

Re-exported from [`devnet/promise/module`](promise/module.md#exposecontext).

### Isolation

Since 0.0.1. Stability: unstable.

A snapshot that reverts when disposed, from `devnet.isolate()`.

```ts
interface Isolation extends AsyncDisposable {
  readonly snapshot: SnapshotValue
  readonly revert: (options?: CallOptions) => Promise<void>
}
```

Re-exported from [`devnet/promise/types`](promise/types.md#isolation).

**Members**

- `revert`: Reverts to the snapshot now; disposing reverts again.

### Manifest

Since 0.0.1. Stability: unstable.

A running devnet described for another process.

```ts
type Manifest = ManifestInternal.Manifest
```

Re-exported from [`devnet/effect/Devnet`](effect/Devnet.md#manifest-type).

### ModuleContext

Since 0.0.1. Stability: unstable.

The context of a Promise `setup`.

```ts
type ModuleContext<Modules> = ContextTypes.ModuleContext<Modules>
```

Re-exported from [`devnet/promise/module`](promise/module.md#modulecontext).

### ModuleOutputs

Since 0.0.1. Stability: unstable.

The outputs of the modules in a `dependsOn` list.

```ts
type Outputs<Deps extends ReadonlyArray<ModuleTypes.AnyModuleRef>> = ModuleTypes.OutputsOf<Deps>
```

Re-exported from [`devnet/promise/module`](promise/module.md#outputs).

### Snapshot

Since 0.0.1. Stability: unstable.

A snapshot of a devnet, from `devnet.snapshot()`: plain data, safe to clone.

```ts
type Snapshot = SnapshotValue
```

Re-exported from [`devnet/effect/Snapshot`](effect/Snapshot.md#snapshot).

### Wallet

Since 0.0.1. Stability: unstable.

A chain's EIP-5792 wallet for one account, from `chain.wallet(account, options)`.

```ts
interface Wallet extends DevnetWallet {
  readonly use: <A>(
    f: (client: DevnetWallet["client"], signal: AbortSignal) => PromiseLike<A>,
    options?: CallOptions
  ) => Promise<A>
}
```

Re-exported from [`devnet/promise/types`](promise/types.md#wallet).

**Example** (Sending an atomic bundle)

```ts
const wallet = devnet.l1.wallet(devnet.accounts[1]!, { atomic: true })
const { id } = await wallet.client.sendCalls({ calls: [{ to: alice, value: 1n }, { to: bob, value: 2n }] })
const { status } = await wallet.client.waitForCallsStatus({ id })
// status === "success"
```

**Members**

- `use`: Runs viem calls with the wallet's client bound to the call's signal.

## Sources

### empty

Since 0.0.1. Stability: unstable.

A fresh chain from anvil's genesis (the default source).

```ts
declare function empty(
  options?: { readonly timestamp?: bigint | undefined; readonly number?: bigint | undefined }
): Empty
```

Re-exported from [`devnet/effect/Source`](effect/Source.md#empty).

### fork

Since 0.0.1. Stability: unstable.

A fork of a live chain; its URL and headers stay secret in logs and errors.

```ts
declare function fork(options: ForkOptions & { readonly state?: State | string | undefined }): Fork
```

Re-exported from [`devnet/effect/Source`](effect/Source.md#fork).

**Example** (Printing a fork without its key)

```ts
import { Source } from "devnet/effect"

const source = Source.fork({ url: "https://eth-mainnet.g.alchemy.com/v2/KEY0123456789", blockNumber: BigInt(1) })
source.toJSON().urls // => ["https://eth-mainnet.g.alchemy.com"]
```

### genesis

Since 0.0.1. Stability: unstable.

A chain from a genesis file or object.

```ts
declare function genesis(genesis: { readonly path: string } | { readonly json: unknown }): Genesis
```

Re-exported from [`devnet/effect/Source`](effect/Source.md#genesis).

### state

Since 0.0.1. Stability: unstable.

A chain from a saved state.

```ts
declare function state(
  path: string,
  options?: { readonly persist?: "load" | "loadAndDump" | { readonly interval: Seconds } | undefined }
): State
```

Re-exported from [`devnet/effect/Source`](effect/Source.md#state).

## Units

### Ether

Since 0.0.1. Stability: unstable.

Whole ether, for anvil's account balances.

```ts
declare function Ether(unbranded: bigint): Ether
```

Re-exported from [`devnet/effect/Units`](effect/Units.md#ether).

**Example** (Funding dev accounts)

```ts
import { Units } from "devnet/effect"

Units.Ether.is(BigInt(1_000_000)) // => true
Units.Ether.is(BigInt(2) ** BigInt(64)) // => false
```

### Millis

Since 0.0.1. Stability: unstable.

Milliseconds.

```ts
declare function Millis(unbranded: number): Millis
```

Re-exported from [`devnet/effect/Units`](effect/Units.md#millis).

### Seconds

Since 0.0.1. Stability: unstable.

Seconds.

```ts
declare function Seconds(unbranded: number): Seconds
```

Re-exported from [`devnet/effect/Units`](effect/Units.md#seconds).

**Example** (Seconds for interval mining)

```ts
import { Units } from "devnet/effect"

Units.Seconds(2) // => 2
Units.Seconds.is(0) // => false
```

### Wei

Since 0.0.1. Stability: unstable.

Wei.

```ts
declare function Wei(unbranded: bigint): Wei
```

Re-exported from [`devnet/effect/Units`](effect/Units.md#wei).

## Viem

### clientDefaults

Since 0.0.1. Stability: unstable.

The client settings devnet uses (no cache, 50 ms polling), for clients you create yourself.

```ts
declare const clientDefaults: { readonly cacheTime: 0; readonly pollingInterval: 50 }
```

Re-exported from [`devnet/viem/client`](viem/client.md#clientdefaults).
