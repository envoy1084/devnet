# devnet/modules/aa

Account abstraction on a devnet chain: the ERC-4337 EntryPoints v0.6–v0.9, an account catalogue (SimpleAccount,
Simple7702, Kernel 3.3, Safe 1.4.1 with its 4337 module, Safe7579), Kernel's factory staking and Pimlico's singleton
paymasters with deposits, installed once and cached.

Every contract is deployed by replaying its public CREATE2 calldata, so it sits at its canonical address with its
real code. The bytecode is third-party data with its own license (GPL-3.0 for the EntryPoints, SimpleAccount and
Safe7579; LGPL-3.0 for Safe; MIT for Kernel and the paymasters); `THIRD_PARTY_NOTICES.md` lists each with its
source.

```ts
import { … } from "devnet/modules/aa"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Bundlers](#bundlers) · [Constants](#constants) · [Constructors](#constructors) · [Models](#models) · [Utility types](#utility-types)

## Bundlers

### alto

Since 0.0.1. Stability: unstable.

Pimlico's Alto as the bundler (`aa({ bundler: alto() })`): the user's `@pimlico/alto` 0.0.21, patched for anvil as
it loads. See `Alto` in `devnet/effect`.

```ts
declare function alto(options?: Options): Bundler.Declaration
```

### rundler

Since 0.0.1. Stability: unstable.

Alchemy's Rundler 0.11 as the bundler (`aa({ bundler: rundler() })`), downloaded and checksummed on first use. See
`Rundler` in `devnet/effect`.

```ts
declare function rundler(options?: Options): Bundler.Declaration
```

## Constants

### entryPointAddresses

Since 0.0.1. Stability: unstable.

The EntryPoints' canonical addresses.

```ts
const entryPointAddresses = {
  "0.6": "0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789",
  "0.7": "0x0000000071727De22E5E9d8BAf0edAc6f37da032",
  "0.8": "0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108",
  "0.9": "0x433709009B8330FDa32311DF1C2AFA402eD8D009"
} as const
```

### senderCreatorAddresses

Since 0.0.1. Stability: unstable.

The SenderCreator each EntryPoint's constructor creates.

```ts
const senderCreatorAddresses = {
  "0.6": "0x7fc98430eAEdbb6070B35B39D798725049088348",
  "0.7": "0xEFC2c1444eBCC4Db75e7613d20C6a62fF67A167C",
  "0.8": "0x449ED7C3e6Fee6a97311d4b55475DF59C44AdD33",
  "0.9": "0x0A630a99Df908A81115A3022927Be82f9299987e"
} as const
```

## Constructors

### aa

Since 0.0.1. Stability: unstable.

Installs account abstraction on the listed chains: the selected EntryPoints and accounts, Kernel's factory
staking, and a funded singleton paymaster per EntryPoint version.

**Details**

Contracts are deployed by replaying their public CREATE2 calldata from the module's deployer, once per chain
fingerprint, and cached; an address that already has code (a fork, a loaded state) is kept. A selection an account
cannot use throws at the declaration: `aa: "kernel@3.3" requires EntryPoint "0.7"`.

```ts
declare function aa<
  const Chains extends string,
  const V extends EntryPointVersion = EntryPointVersion,
  const A extends AccountId = "simple" | "simple7702",
  const B extends BundlerOption = "dev",
  const P extends PaymasterOption = true
>(
  options: AaOptions<Chains, V, A, B, P> & Compatible<NoInfer<V>, NoInfer<A>>
): SetupModule.SetupModule<"aa", Data<V>, {}, never, Chains, never, never, AaContribution<A, B, P>>
```

**Example** (Account abstraction on one chain)

```ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { aa } from "devnet/modules/aa"

const Local = defineDevnet({ chains: { l1: ethereum() }, modules: [aa({ chains: ["l1"] })] })
await using devnet = await createDevnet(Local)
devnet.l1.aa.entryPoints["0.7"].address // "0x0000000071727De22E5E9d8BAf0edAc6f37da032"
```

## Models

### AaBundler

Since 0.0.1. Stability: unstable.

The bundler `aa` started on a chain (Effect form): its endpoint, a viem transport that answers in process, the
EntryPoints it serves, `flush` to make queued operations land, and a viem bundler client.

```ts
interface AaBundler {
  readonly kind: Bundler.Kind
  readonly url: string
  readonly transport: Transport
  readonly entryPoints: ReadonlyArray<{ readonly version: EntryPointVersion; readonly address: Address }>
  readonly flush: Effect.Effect<void, DevnetError.DevnetError>
  readonly validate: (
    userOperation: UserOperation,
    options: { readonly entryPoint: Address }
  ) => Effect.Effect<DevBundler.ValidationReport, DevnetError.DevnetError>
  readonly setBundling: (mode: DevBundler.Bundling) => Effect.Effect<void, DevnetError.DevnetError>
  readonly clear: Effect.Effect<void, DevnetError.DevnetError>
  readonly dumpMempool: (entryPoint?: Address) => Effect.Effect<ReadonlyArray<unknown>, DevnetError.DevnetError>
  readonly reputation: {
    readonly dump: (
      entryPoint?: Address
    ) => Effect.Effect<ReadonlyArray<DevBundler.ReputationEntry>, DevnetError.DevnetError>
    readonly set: (
      entries: ReadonlyArray<Omit<DevBundler.ReputationEntry, "status">>,
      entryPoint?: Address
    ) => Effect.Effect<void, DevnetError.DevnetError>
  }
  readonly client: <account extends SmartAccount | undefined = undefined>(
    options?: {
      readonly account?: account | undefined
      readonly sponsor?: Sponsor | undefined
      readonly bundleOnReceipt?: boolean | undefined
    }
  ) => BundlerClient<Transport, Chain | undefined, account>
}
```

**Members**

- `url`: JSON-RPC over HTTP: `http://127.0.0.1:<port>/bundler` for the dev bundler.
- `flush`: Bundles every eligible queued operation now (nothing to do in `immediate` mode).
- `validate`: Full ERC-7562 validation of an operation without sending it (the dev bundler only; others fail `Unsupported`):
  see `DevBundler.validate`.
- `setBundling`: Switches when the bundler bundles: each operation at once, as they arrive, or on `flush`.
- `clear`: Drops every queued operation and the reputation the bundler kept (`debug_bundler_clearState`).
- `dumpMempool`: The queued operations of an EntryPoint, the first served by default.
- `reputation`: The bundler's ERC-7562 reputation of the entities it saw, per EntryPoint (the first served by default).
- `client`: A viem bundler client on the chain's client and `transport`, polling every 50 ms. With `sponsor`, the mock
  paymaster pays: `true` under the first policy, `{ policy }` under a named one, `{ token }` in an ERC-20 token.
  With `bundleOnReceipt`, a missing receipt triggers a flush and another lookup. Reading a mined receipt
  leaves queued operations alone, even when the client is reused across snapshots.

### AaBundlerPromise

Since 0.0.1. Stability: unstable.

The bundler `aa` started on a chain (Promise form).

```ts
interface AaBundlerPromise
  extends Omit<AaBundler, "flush" | "validate" | "setBundling" | "clear" | "dumpMempool" | "reputation">
{
  readonly flush: (options?: { readonly signal?: AbortSignal | undefined }) => Promise<void>
  readonly setBundling: (mode: DevBundler.Bundling, options?: CallOptions) => Promise<void>
  readonly clear: (options?: CallOptions) => Promise<void>
  readonly dumpMempool: (entryPoint?: Address, options?: CallOptions) => Promise<ReadonlyArray<unknown>>
  readonly reputation: {
    readonly dump: (entryPoint?: Address, options?: CallOptions) => Promise<ReadonlyArray<DevBundler.ReputationEntry>>
    readonly set: (
      entries: ReadonlyArray<Omit<DevBundler.ReputationEntry, "status">>,
      entryPoint?: Address,
      options?: CallOptions
    ) => Promise<void>
  }
  readonly validate: (
    userOperation: UserOperation,
    options: { readonly entryPoint: Address; readonly signal?: AbortSignal | undefined }
  ) => Promise<DevBundler.ValidationReport>
}
```

### AaContribution

Since 0.0.1. Stability: unstable.

What `aa`'s start half adds to `devnet.<chain>.aa`, next to its setup data. `bundler` and `paymaster` follow the
options `B` and `P`: present by default, `undefined` with `bundler: "none"` or `paymaster: false`.

```ts
interface AaContribution<
  A extends AccountId = AccountId,
  B extends BundlerOption = BundlerOption,
  P extends PaymasterOption = PaymasterOption
> extends Module.Contribution {
  readonly effect: {
    /** `undefined` with `bundler: "none"`. */
    readonly bundler: WithBundler<B, AaBundler>
    /** `undefined` with `paymaster: false`. */
    readonly paymaster: WithPaymaster<P, AaPaymaster>
    readonly accounts: AccountHelpers<A, "effect">
    /**
     * Sends a user operation and waits for its receipt: signs the EIP-7702 authorization a 7702 account still needs,
     * flushes the bundler, and fails with `UserOperationReverted` when the call reverted (unless `allowFailure`).
     */
    readonly sendUserOperation: (
      options: SendUserOperationOptions
    ) => Effect.Effect<SentUserOperation, DevnetError.DevnetError>
    /**
     * Deploys an account with a plain transaction: a factory account by its factory call, as the EntryPoint's
     * SenderCreator makes it; a 7702 account by a delegation from devnet's relayer. `undefined` when it already is.
     */
    readonly deploy: (account: SmartAccount) => Effect.Effect<TransactionReceipt | undefined, DevnetError.DevnetError>
    /** Tops every paymaster's deposit up to its initial amount when below its threshold, in storage. */
    readonly upkeep: Effect.Effect<void, DevnetError.DevnetError>
  }
  readonly promise: {
    readonly bundler: WithBundler<B, AaBundlerPromise>
    readonly paymaster: WithPaymaster<P, AaPaymasterPromise>
    readonly accounts: AccountHelpers<A, "promise">
    readonly sendUserOperation: (
      options: SendUserOperationOptions,
      callOptions?: CallOptions
    ) => Promise<SentUserOperation>
    readonly deploy: (account: SmartAccount, callOptions?: CallOptions) => Promise<TransactionReceipt | undefined>
    readonly upkeep: (callOptions?: CallOptions) => Promise<void>
  }
  readonly services: never
}
```

### AaOptions

Since 0.0.1. Stability: unstable.

The options of `aa`.

```ts
interface AaOptions<
  Chains extends string,
  V extends EntryPointVersion,
  A extends AccountId,
  B extends BundlerOption = BundlerOption,
  P extends PaymasterOption = PaymasterOption
> {
  readonly chains: ReadonlyArray<Chains>
  readonly entryPoints?: ReadonlyArray<V> | undefined
  readonly accounts?: ReadonlyArray<A> | undefined
  readonly paymaster?: P
  readonly bundler?: B
  readonly staking?: { readonly factories?: boolean | undefined } | undefined
}
```

**Members**

- `entryPoints`: All four by default.
- `accounts`: `["simple", "simple7702"]` by default.
- `paymaster`: The mock paymaster: on by default.
- `bundler`: The bundler on each chain: `"dev"` (the default, in process), `"none"`, or a declaration such as
  `Bundler.dev({ bundling: "manual" })`.
- `staking`: Approve and stake Kernel's factory on its FactoryStaker (true by default; Kernel 3.3 needs it under ERC-7562).

### AaPaymaster

Since 0.0.1. Stability: unstable.

The mock ERC-7677 paymaster `aa` serves on a chain (Effect form): its endpoint and in-process transport, the
singleton paymaster of each EntryPoint version, a viem paymaster client, and `setPolicy`, which lasts until the
devnet reverts (the end of the test).

```ts
interface AaPaymaster {
  readonly url: string
  readonly transport: Transport
  readonly addresses: Readonly<Partial<Record<EntryPointVersion, Address>>>
  readonly client: () => PaymasterClient
  readonly setPolicy: (policy: Policy) => Effect.Effect<void, DevnetError.DevnetError>
}
```

**Members**

- `url`: `http://127.0.0.1:<port>/paymaster`.
- `setPolicy`: Replaces the policy with the same id, or adds one. In a test worker attached to the devnet the paymaster runs in
  the main process, so a policy with a `sponsor` function fails with `Unsupported` there.

### AaPaymasterPromise

Since 0.0.1. Stability: unstable.

The mock paymaster (Promise form).

```ts
interface AaPaymasterPromise extends Omit<AaPaymaster, "setPolicy"> {
  readonly setPolicy: (policy: Policy, options?: { readonly signal?: AbortSignal | undefined }) => Promise<void>
}
```

### AccountHelpers

Since 0.0.1. Stability: unstable.

A constructor for each selected account: `simple`, `simple7702`, `kernel`, `safe`, `safe7579`. Kernel and Safe use
`permissionless`, which must be installed (`PackageMissing` otherwise).

```ts
type AccountHelpers<A extends AccountId, M extends "effect" | "promise"> = {
  readonly [K in A as HelperName[K]]: M extends "effect"
    ? (options: AccountOptions[K]) => Effect.Effect<SmartAccount, DevnetError.DevnetError>
    : (options: AccountOptions[K], callOptions?: CallOptions) => Promise<SmartAccount>
}
```

### AccountId

Since 0.0.1. Stability: unstable.

An account of the catalogue. `simple` works with every EntryPoint version, `simple7702` with v0.8 and v0.9,
`kernel@3.3` and `safe7579` with v0.7, `safe@1.4.1` with v0.6 and v0.7.

```ts
type AccountId = "simple" | "simple7702" | "kernel@3.3" | "safe@1.4.1" | "safe7579"
```

### AccountOptions

Since 0.0.1. Stability: unstable.

The options of each account constructor.

```ts
interface AccountOptions {
  readonly simple: {
    readonly owner: LocalAccount
    readonly entryPoint?: EntryPointVersion | undefined
    readonly index?: bigint | undefined
  }
  readonly simple7702: { readonly owner: PrivateKeyAccount; readonly entryPoint?: "0.8" | "0.9" | undefined }
  readonly "kernel@3.3": {
    readonly owner: LocalAccount
    readonly eip7702?: boolean | undefined
    readonly index?: bigint | undefined
  }
  readonly "safe@1.4.1": {
    readonly owners: ReadonlyArray<LocalAccount>
    readonly threshold?: bigint | undefined
    readonly entryPoint?: "0.6" | "0.7" | undefined
    readonly saltNonce?: bigint | undefined
  }
  readonly safe7579: {
    readonly owners: ReadonlyArray<LocalAccount>
    readonly threshold?: bigint | undefined
    readonly saltNonce?: bigint | undefined
  }
}
```

**Members**

- `simple`: A SimpleAccount; on the newest selected EntryPoint by default.
- `simple7702`: An EOA delegated to Simple7702Account; on the newest of v0.8 and v0.9 selected by default.
- `"kernel@3.3"`: Kernel 3.3 with an ECDSA owner, or (with `eip7702`) the owner's EOA delegated to Kernel.
- `"safe@1.4.1"`: Safe 1.4.1 with its 4337 module.
- `safe7579`: Safe 1.4.1 with the Safe7579 adapter, set up through its launchpad.

### BundlerOption

Since 0.0.1. Stability: unstable.

The `bundler` option of `aa`.

```ts
type BundlerOption = "dev" | "none" | Bundler.Declaration | undefined
```

### Compatible

Since 0.0.1. Stability: unstable.

Rejects, at the declaration, an account none of the selected EntryPoint versions serves.

```ts
type Compatible<V extends EntryPointVersion, A extends AccountId> = [Unserved<V, A>] extends [never] ? unknown
  : DevnetTypeError<`aa: "${Unserved<V, A>}" requires another EntryPoint version`>
```

### Data

Since 0.0.1. Stability: unstable.

What `aa` installs on a chain: a contract for each selected EntryPoint, the address of every installed contract
by catalogue id (`"kernel-factory@0.3.3"`, `"entrypoint@0.7/senderCreator"`), the paymaster for each version, and
whether each contract was installed or already there.

```ts
interface Data<V extends EntryPointVersion = EntryPointVersion> {
  readonly entryPoints: {
    readonly [K in V]: ContractRef.ContractRef<EntryPointAbi[K], `entryPoint0${K extends `0.${infer N}` ? N : never}`>
  }
  readonly addresses: Readonly<Record<string, Address>>
  readonly paymasters: { readonly [K in V]?: Address }
  readonly installed: Readonly<Record<string, "installed" | "existing">>
}
```

### EntryPointAbi

Since 0.0.1. Stability: unstable.

The ABI of each EntryPoint version, as viem has them.

```ts
interface EntryPointAbi {
  readonly "0.6": typeof entryPoint06Abi
  readonly "0.7": typeof entryPoint07Abi
  readonly "0.8": typeof entryPoint08Abi
  readonly "0.9": typeof entryPoint09Abi
}
```

### EntryPointVersion

Since 0.0.1. Stability: unstable.

An ERC-4337 EntryPoint version.

```ts
type EntryPointVersion = "0.6" | "0.7" | "0.8" | "0.9"
```

### PaymasterOption

Since 0.0.1. Stability: unstable.

The `paymaster` option of `aa`.

```ts
type PaymasterOption = boolean | PaymasterOptions | undefined
```

### PaymasterOptions

Since 0.0.1. Stability: unstable.

The mock paymaster's options.

```ts
interface PaymasterOptions {
  readonly policies?: ReadonlyArray<Policy> | undefined
  readonly erc20?:
    | {
      readonly tokens: Readonly<Record<string, { readonly address: Address; readonly exchangeRate: bigint }>>
    }
    | undefined
  readonly deposit?: { readonly initial?: bigint | undefined; readonly threshold?: bigint | undefined } | undefined
  readonly validity?: { readonly validAfter?: number | undefined; readonly validUntil?: number | undefined } | undefined
  readonly sponsor?: { readonly name: string; readonly icon?: string | undefined } | undefined
}
```

**Members**

- `policies`: `[{ id: "devnet", sponsor: "always" }]` by default.
- `erc20`: ERC-20 mode: tokens the paymaster accepts, with their price in token units per ether (18 decimals).
- `deposit`: The deposit each paymaster starts with (1,000 ether) and tops up to when below `threshold` (10 ether).
- `validity`: The window signed into `paymasterData`, in chain-time seconds (0 and 0 by default: always valid).
- `sponsor`: The `sponsor` ERC-7677 returns with stub data.

### Policy

Since 0.0.1. Stability: unstable.

A sponsorship policy of the mock paymaster: which operations it sponsors.

```ts
interface Policy {
  readonly id: string
  readonly sponsor: "always" | "never" | ((request: SponsorRequest) => boolean | Promise<boolean>)
  readonly senders?: ReadonlyArray<Address> | undefined
  readonly maxOps?: number | undefined
}
```

**Members**

- `senders`: Only these senders.
- `maxOps`: At most this many sponsored operations per isolation scope (per test).

### SendUserOperationOptions

Since 0.0.1. Stability: unstable.

The options of `sendUserOperation`.

```ts
interface SendUserOperationOptions {
  readonly account: SmartAccount
  readonly calls: ReadonlyArray<
    { readonly to: Address; readonly value?: bigint | undefined; readonly data?: Hex | undefined }
  >
  readonly sponsor?: Sponsor | undefined
  readonly authorization?: "auto" | SignedAuthorization | undefined
  readonly allowFailure?: boolean | undefined
  readonly gas?:
    | {
      readonly callGasLimit?: bigint | undefined
      readonly verificationGasLimit?: bigint | undefined
      readonly preVerificationGas?: bigint | undefined
      readonly paymasterVerificationGasLimit?: bigint | undefined
      readonly paymasterPostOpGasLimit?: bigint | undefined
    }
    | undefined
}
```

**Members**

- `authorization`: `"auto"` (the default) signs one when a 7702 account's owner is not delegated to its implementation yet.
- `allowFailure`: Resolve with a reverted operation's receipt instead of failing with `UserOperationReverted`.
- `gas`: Fixed gas limits. With `callGasLimit`, `verificationGasLimit` and `preVerificationGas` nothing is estimated, so an
  operation whose call reverts is still sent (estimation refuses it).

### SentUserOperation

Since 0.0.1. Stability: unstable.

A sent user operation: its hash and its receipt.

```ts
interface SentUserOperation {
  readonly hash: Hash
  readonly receipt: UserOperationReceipt
}
```

### Sponsor

Since 0.0.1. Stability: unstable.

Who pays for a user operation: the account itself (`false`, the default), the mock paymaster (`true`, or under a
named policy), or the account in an ERC-20 token through the paymaster.

```ts
type Sponsor = boolean | { readonly policy?: string | undefined } | { readonly token: Address }
```

### SponsorRequest

Since 0.0.1. Stability: unstable.

What a policy's `sponsor` function decides on.

```ts
interface SponsorRequest {
  readonly userOperation: Readonly<Record<string, unknown>>
  readonly entryPoint: Address
  readonly chainId: number
  readonly context: unknown
}
```

## Utility types

### WithBundler

Since 0.0.1. Stability: unstable.

`T` when the `bundler` option `B` starts a bundler, `undefined` for `"none"`.

```ts
type WithBundler<B extends BundlerOption, T> = B extends "none" ? undefined : T
```

### WithPaymaster

Since 0.0.1. Stability: unstable.

`T` when the `paymaster` option `P` starts the mock paymaster, `undefined` for `false`.

```ts
type WithPaymaster<P extends PaymasterOption, T> = P extends false ? undefined : T
```
