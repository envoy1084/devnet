# devnet/effect/Chain

The chains of a devnet: how to declare one, and the handle of one that runs.

A declaration is pure data (`Chain.ethereum({ … })`, `Chain.opStack({ parent: "l1" })`): its family, chain id,
hardfork, where its state comes from and anvil's options. `Devnet.layer` starts it, and `Devnet.chain(D, name)`
gives its running handle.

```ts
import { Chain } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constants](#constants) · [Constructors](#constructors) · [Guards](#guards) · [Layers](#layers) · [Models](#models) · [Services](#services)

## Constants

### reservedNames

Since 0.0.1. Stability: unstable.

The names a module may not take: they are members of the chain handle, where modules put their fields.

```ts
declare const reservedNames: ReadonlySet<string>
```

## Constructors

### base

Since 0.0.1. Stability: unstable.

Declares a Base chain, settling on `parent`, an Ethereum chain of the same devnet.

```ts
declare function base<const Id extends number = number, const Parent extends string | undefined = undefined>(
  options?: ChainConfig.ChildChainOptions<Id, Parent>
): ChainConfig.ChainConfig<"base", Id, Parent>
```

### celo

Since 0.0.1. Stability: unstable.

Declares a Celo chain.

```ts
declare function celo<const Id extends number = number>(
  options?: ChainConfig.ChainOptions<Id>
): ChainConfig.ChainConfig<"celo", Id, undefined>
```

### custom

Since 0.0.1. Stability: unstable.

Declares a chain of a custom family (`Family.custom`), or of Ethereum's rules with another viem chain.

```ts
declare function custom<const Id extends number = number>(
  options?: ChainConfig.ChainOptions<Id> & { readonly family?: Family.Family.Any | undefined }
): ChainConfig.ChainConfig<"custom", Id, undefined>
```

### ethereum

Since 0.0.1. Stability: unstable.

Declares an Ethereum chain.

**Details**

Without a `chainId`, the chain gets the family's default (31337), or the next free id when another chain of the
devnet already uses it. The hardfork defaults to `"mainnet"`, the source to an empty genesis at a pinned time.

```ts
declare function ethereum<const Id extends number = number>(
  options?: ChainConfig.ChainOptions<Id>
): ChainConfig.ChainConfig<"ethereum", Id, undefined>
```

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
  options?: ChainConfig.ChainOptions<Id>
): ChainConfig.ChainConfig<"monad", Id, undefined>
```

### opStack

Since 0.0.1. Stability: unstable.

Declares an OP Stack chain, settling on `parent`, an Ethereum chain of the same devnet.

```ts
declare function opStack<const Id extends number = number, const Parent extends string | undefined = undefined>(
  options?: ChainConfig.ChildChainOptions<Id, Parent>
): ChainConfig.ChainConfig<"opStack", Id, Parent>
```

### preset

Since 0.0.1. Stability: unstable.

Declares a real chain from a preset (`Family.presets`): its chain id, pinned hardfork and viem chain. Fork-only
presets need a `Source.fork` source.

```ts
declare function preset<
  const P extends Family.Preset<Family.Family.Any, true>,
  const Parent extends string | undefined = undefined
>(
  preset: P,
  options: ChainConfig.PresetOptions<P, Parent>
): ChainConfig.ChainConfig<P["family"]["name"] & ChainConfig.FamilyName, P["chainId"], Parent>
```

### tempo

Since 0.0.1. Stability: unstable.

Declares a Tempo chain, run by `anvil --network tempo`.

```ts
declare function tempo<const Id extends number = number>(
  options?: ChainConfig.ChainOptions<Id> & { readonly feeToken?: Address | undefined }
): ChainConfig.ChainConfig<"tempo", Id, undefined>
```

## Guards

### isDeclaration

Since 0.0.1. Stability: unstable.

Checks whether a value is a chain declaration.

```ts
declare function isDeclaration(u: unknown): u is Declaration
```

### isHandle

Since 0.0.1. Stability: unstable.

Checks whether a value is a running chain's handle.

```ts
declare function isHandle(u: unknown): u is Handle
```

## Layers

### layerCurrent

Since 0.0.1. Stability: unstable.

Provides `Current` from one chain of a running devnet.

```ts
declare function layerCurrent<D extends AnyDevnet, const K extends ChainNames<D>>(
  devnet: D,
  chain: K
): Layer.Layer<Current, never, ChainServiceIds<IdOf<D>, K>>
```

## Models

### ChildOptions

Since 0.0.1. Stability: unstable.

The options of a chain that settles on a parent (OP Stack, Base).

```ts
type ChildOptions<Id extends number = number, Parent extends string | undefined = string | undefined> =
  ChainConfig.ChildChainOptions<Id, Parent>
```

### Declaration

Since 0.0.1. Stability: unstable.

A chain declaration: its family, chain id, parent, hardfork, source and anvil's options.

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

### Handle

Since 0.0.1. Stability: unstable.

A running chain: its viem client, its details, and Effect verbs for the anvil operations tests use most.

**Details**

`client` is a real viem test client with the family's actions and `client.devnet.*`; its account is the first dev
account, so it can send without passing one. `use` runs viem calls as an effect: interrupting it aborts the
requests, and viem errors become `DevnetError` reasons. The URLs stay the same across `restart`, so the client
keeps working.

```ts
interface Handle<out Name extends string = string, out Client = DevnetClient> extends Inspectable.Inspectable {
  readonly [HandleTypeId]: typeof HandleTypeId
  readonly name: Name
  readonly devnet: string
  readonly chainId: number
  readonly family: ChainConfig.FamilyName
  readonly hardfork: string
  readonly parent: string | undefined
  readonly chain: ViemChain
  readonly client: Client
  readonly transport: TransportHandle
  readonly rpcUrl: string
  readonly wsUrl: string
  readonly accounts: ReadonlyArray<PrivateKeyAccount>
  readonly logs: Stream.Stream<Logs.LogLine>
  readonly status: Effect.Effect<Status>
  readonly statusChanges: Stream.Stream<Status>
  readonly restart: Effect.Effect<void, DevnetError.DevnetError>
  readonly use: <A>(
    f: (client: Client, signal: AbortSignal) => PromiseLike<A>
  ) => Effect.Effect<A, DevnetError.DevnetError>
  readonly mine: (
    params?: { readonly blocks?: number | undefined; readonly interval?: number | undefined }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly setBalance: (
    params: { readonly address: Address; readonly value: bigint }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly impersonate: (
    params: { readonly address: Address; readonly lendEther?: bigint | undefined }
  ) => Effect.Effect<JsonRpcAccount, DevnetError.DevnetError, Scope.Scope>
  readonly fund: (params: {
    readonly address: Address
    readonly ether?: bigint | undefined
    readonly tokens?: Readonly<Record<Address, bigint>> | undefined
    readonly mine?: boolean | undefined
  }) => Effect.Effect<void, DevnetError.DevnetError>
  readonly setAllowance: (params: {
    readonly token: Address
    readonly owner: Address
    readonly spender: Address
    readonly amount: bigint
  }) => Effect.Effect<void, DevnetError.DevnetError>
  readonly dealErc20: (
    params: { readonly token: Address; readonly to: Address; readonly amount: bigint }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly send: (request: SendParameters) => Effect.Effect<SendReturnType, DevnetError.DevnetError>
  readonly simulateAt: <const calls extends ReadonlyArray<unknown>>(
    options: SimulateAtOptions<calls>
  ) => Effect.Effect<SimulateAtResult<calls>, DevnetError.DevnetError>
  readonly deploy: <const abi extends Abi>(
    parameters: DeployArtifactParameters<abi>
  ) => Effect.Effect<
    DeployArtifactReturnType<abi, Client extends ViemClient ? Client : ViemClient>,
    DevnetError.DevnetError
  >
  readonly label: (
    parameters: { readonly address: Address; readonly label: string; readonly abi?: Abi | undefined }
  ) => Effect.Effect<void>
  readonly snapshot: Effect.Effect<SnapshotValue, DevnetError.DevnetError>
  readonly revert: (snapshot: SnapshotValue) => Effect.Effect<void, DevnetError.DevnetError>
// … 3 more lines
```

**Members**

- `devnet`: The identifier of the devnet the chain belongs to.
- `hardfork`: The hardfork anvil runs, as its flag value (`"prague"`, `"optimism:karst"`).
- `transport`: The devnet transport's handle: the RPC log, the ABI registry, the URLs.
- `accounts`: The dev accounts, as local accounts, so sends are signed here and take the sync path.
- `logs`: The node's log lines, redacted: the buffered ones, then new ones.
- `statusChanges`: The current status, then every change.
- `restart`: Restarts the node on the same port from its declared source.
- `use`: Runs viem calls as an effect; see the interface's details.
- `mine`: Mines `blocks` blocks (1 by default), `interval` seconds apart (the chain's `timestampInterval` by default).
- `impersonate`: Impersonates an address until the scope closes. With `lendEther`, its balance is topped up for the scope and set
  back to exactly what it was afterwards.
- `fund`: Funds an address without a transaction: `ether` in wei, and exact `tokens` balances (by token address) with
  `fundErc20`'s strategies. With `mine`, mines a block afterwards.
- `setAllowance`: Sets an ERC-20 allowance and checks it.
- `send`: Sends a transaction and returns its receipt; a revert fails with `ContractReverted` naming the deepest call.
- `simulateAt`: Runs calls as if in the next block at a chosen time, without changing anything.
- `deploy`: Deploys an artifact (linking `libraries`; through the deterministic deployer with `salt`) and registers its
  label; the result has a viem contract instance on this chain's client.
- `label`: Names an address (with its ABI) for traces, logs and reverts.
- `snapshot`: A snapshot of this chain only.
- `revert`: Reverts to a snapshot; the snapshot stays usable, the later ones are dropped.
- `wallet`: An EIP-1193 wallet for `account` on this chain that serves EIP-5792 bundles, atomically with `atomic`; see
  `createDevnetWallet` in `devnet/viem`.
- `safeWallet`: Deploys a Safe of `owners` (or attaches to `address`) and serves it as Safe{Wallet} does over WalletConnect:
  sends are proposals the owners confirm and execute; see `createSafeWallet` in `devnet/viem`.

### OpL1Contracts

Since 0.0.1. Stability: unstable.

The L1 contracts of an OP Stack chain, for viem's L1/L2 actions (`depositTransaction`, withdrawals) and the relayer.

```ts
interface OpL1Contracts {
  readonly portal: Address
  readonly l1CrossDomainMessenger: Address
  readonly l1StandardBridge: Address
  readonly systemConfig: Address
  readonly disputeGameFactory: Address
  readonly anchorStateRegistry: Address
  readonly ethLockbox?: Address | undefined
}
```

### Options

Since 0.0.1. Stability: unstable.

The options every chain declaration takes.

```ts
type Options<Id extends number = number> = ChainConfig.ChainOptions<Id>
```

### SafeWallet

Since 0.0.1. Stability: unstable.

A Safe wallet of a running chain (`chain.safeWallet(options)`): `createSafeWallet`'s Safe, provider, transport and
client, with the owners' side of the multisig as effects, and `use` to run calls on its client.

**Details**

The provider answers `eth_sendTransaction` and `wallet_sendCalls` with a proposal's `safeTxHash`, confirmed by the
first owner. `confirm` adds another owner's signature, and `execute` runs the proposal through `execTransaction`;
with `autoExecute`, a proposal runs as soon as it has the Safe's threshold. `wallet_getCallsStatus` reports 100
until then. The chain needs the Safe contracts: `safe({ chains, versions: ["1.4.1"] })` from `devnet/modules/safe`.

```ts
interface SafeWallet extends Omit<ViemSafeWallet, "propose" | "confirm" | "execute"> {
  readonly propose: (
    transaction: Parameters<ViemSafeWallet["propose"]>[0]
  ) => Effect.Effect<SafeProposal, DevnetError.DevnetError>
  readonly confirm: (safeTxHash: Hex, owner: Address) => Effect.Effect<SafeProposal, DevnetError.DevnetError>
  readonly execute: (safeTxHash: Hex) => Effect.Effect<SafeProposal, DevnetError.DevnetError>
  readonly use: <A>(
    f: (client: ViemSafeWallet["client"], signal: AbortSignal) => PromiseLike<A>
  ) => Effect.Effect<A, DevnetError.DevnetError>
}
```

**Example** (A 2-of-2 Safe that an app sends through)

```ts
import { Devnet } from "devnet/effect"
import { Effect } from "effect"

const program = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  const [alice, bob] = [l1.accounts[1]!, l1.accounts[2]!]
  const safe = yield* l1.safeWallet({ owners: [alice, bob], threshold: 2, autoExecute: true })
  const { id } = yield* safe.use((client) => client.sendCalls({ calls: [{ to: carol, value: 1n }] }))
  // Pending: the app waits for the second owner.
  yield* safe.confirm(id as `0x${string}`, bob.address)
  const status = yield* safe.use((client) => client.waitForCallsStatus({ id }))
  // status.status === "success"
})
```

**Members**

- `propose`: Proposes a Safe transaction at the next free nonce, confirmed by the first owner.
- `confirm`: Adds `owner`'s signature to a proposal; with `autoExecute`, executes it once it has enough.
- `execute`: Executes a proposal with its confirmations through `execTransaction`.
- `use`: Runs viem calls on the wallet's client as an effect, as `Handle.use` does on the chain's client.

### Status

Since 0.0.1. Stability: unstable.

Where a running chain is in its life.

```ts
type Status =
  | { readonly _tag: "Starting" }
  | { readonly _tag: "Running" }
  | { readonly _tag: "Restarting" }
  | {
    readonly _tag: "Crashed"
    readonly exitCode: number | undefined
    readonly signal: string | undefined
    readonly tail: ReadonlyArray<string>
  }
  | { readonly _tag: "Stopped" }
  | { readonly _tag: "Attached" }
```

**Members**

- `tail`: The last lines anvil printed.

### Wallet

Since 0.0.1. Stability: unstable.

A wallet of a running chain (`chain.wallet(account, options)`): `createDevnetWallet`'s provider, transport and
client, and `use` to run calls on its client as an effect.

**Details**

The wallet signs as its account and sends through the chain's node. `wallet_sendCalls` sends the whole bundle
before it answers, so viem's `waitForCallsStatus` returns at once. With `atomic`, a bundle runs inside an
`evm_snapshot` reverted when a call fails; `rejectAfter: n` rejects every send after the n-th with 4001.

```ts
interface Wallet extends DevnetWallet {
  readonly use: <A>(
    f: (client: DevnetWallet["client"], signal: AbortSignal) => PromiseLike<A>
  ) => Effect.Effect<A, DevnetError.DevnetError>
}
```

**Example** (Sending an atomic bundle)

```ts
import { Devnet } from "devnet/effect"
import { Effect } from "effect"

const program = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  const wallet = l1.wallet(l1.accounts[1]!, { atomic: true })
  const status = yield* wallet.use(async (client) => {
    const { id } = await client.sendCalls({ calls: [{ to: alice, value: 1n }, { to: bob, value: 2n }] })
    return client.waitForCallsStatus({ id })
  })
  // status.status === "success"
})
```

**Members**

- `use`: Runs viem calls on the wallet's client as an effect, as `Handle.use` does on the chain's client.

## Services

### Current

Since 0.0.1. Stability: unstable.

The chain code runs against when it does not name one, provided with `layerCurrent`.

```ts
class Current extends Context.Service<Current, Handle>()("devnet/Chain/Current") {}
```
