# devnet/effect/Tempo

Tempo chains as effects: fee tokens funded without a transaction, the account that sponsors fees, TIP-20 tokens and
the development consensus identity. Every verb takes a Tempo chain's handle and fails with `Unsupported` on a chain
of another family; `Devnet.chain` types the handle, so that is a type error too.

**Example** (A test account that holds no fee token, sponsored for one scope)

```ts
const pay = yield * Devnet.chain(Local, "pay")
yield * Tempo.fundFeeToken(pay, { to: alice.address, amount: BigInt(1_000_000) })
yield * Tempo.withFeePayer(pay, sponsor)
```

```ts
import { Tempo } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Actions](#actions) · [Getters](#getters) · [Models](#models)

## Actions

### createToken

Since 0.0.1. Stability: unstable.

Creates a TIP-20 token at an address, without a transaction, and returns its address.

```ts
declare function createToken(
  parameters: CreateTokenParameters
): (chain: TempoChain) => Effect.Effect<Address, DevnetError.DevnetError>
declare function createToken(
  chain: TempoChain,
  parameters: CreateTokenParameters
): Effect.Effect<Address, DevnetError.DevnetError>
```

### fundFeeToken

Since 0.0.1. Stability: unstable.

Adds `amount` to an address's fee-token balance without a transaction (the chain's fee token unless `token` is
named), and returns the token and the new balance.

```ts
declare function fundFeeToken(
  parameters: { readonly to: Address; readonly amount: bigint; readonly token?: Address | undefined }
): (chain: TempoChain) => Effect.Effect<{ readonly token: Address; readonly balance: bigint }, DevnetError.DevnetError>
declare function fundFeeToken(
  chain: TempoChain,
  parameters: { readonly to: Address; readonly amount: bigint; readonly token?: Address | undefined }
): Effect.Effect<{ readonly token: Address; readonly balance: bigint }, DevnetError.DevnetError>
```

### rotateConsensusIdentity

Since 0.0.1. Stability: unstable.

Schedules a new development consensus identity and returns it.

```ts
declare function rotateConsensusIdentity(chain: TempoChain): Effect.Effect<ConsensusIdentity, DevnetError.DevnetError>
```

### setFeeAmmLiquidity

Since 0.0.1. Stability: unstable.

Mints fee AMM liquidity for a pair of user and validator fee tokens, without a transaction.

```ts
declare function setFeeAmmLiquidity(
  parameters: { readonly userToken: Address; readonly validatorToken: Address; readonly amount: bigint }
): (chain: TempoChain) => Effect.Effect<void, DevnetError.DevnetError>
declare function setFeeAmmLiquidity(
  chain: TempoChain,
  parameters: { readonly userToken: Address; readonly validatorToken: Address; readonly amount: bigint }
): Effect.Effect<void, DevnetError.DevnetError>
```

### setFeeToken

Since 0.0.1. Stability: unstable.

Sets the token an account pays fees in, without a transaction.

```ts
declare function setFeeToken(
  parameters: { readonly account: Address; readonly token: Address }
): (chain: TempoChain) => Effect.Effect<void, DevnetError.DevnetError>
declare function setFeeToken(
  chain: TempoChain,
  parameters: { readonly account: Address; readonly token: Address }
): Effect.Effect<void, DevnetError.DevnetError>
```

### setFeeTokenBalance

Since 0.0.1. Stability: unstable.

Sets an address's fee-token balance exactly, without a transaction.

```ts
declare function setFeeTokenBalance(
  parameters: { readonly address: Address; readonly amount: bigint; readonly token?: Address | undefined }
): (chain: TempoChain) => Effect.Effect<void, DevnetError.DevnetError>
declare function setFeeTokenBalance(
  chain: TempoChain,
  parameters: { readonly address: Address; readonly amount: bigint; readonly token?: Address | undefined }
): Effect.Effect<void, DevnetError.DevnetError>
```

### setValidatorFeeToken

Since 0.0.1. Stability: unstable.

Sets the token a validator receives fees in, without a transaction.

```ts
declare function setValidatorFeeToken(
  parameters: { readonly validator: Address; readonly token: Address }
): (chain: TempoChain) => Effect.Effect<void, DevnetError.DevnetError>
declare function setValidatorFeeToken(
  chain: TempoChain,
  parameters: { readonly validator: Address; readonly token: Address }
): Effect.Effect<void, DevnetError.DevnetError>
```

### withFeePayer

Since 0.0.1. Stability: unstable.

Sponsors the chain client's transactions with `account` until the scope closes, then restores the previous
sponsor, which it returns. The client signs for the sponsor itself: transactions of accounts that hold no fee token
go through. Pass `null` to send unsponsored meanwhile. A revert of the devnet restores the sponsor of the snapshot's
time.

```ts
declare function withFeePayer(
  account: LocalAccount | null
): (chain: TempoChain) => Effect.Effect<SponsorChange, DevnetError.DevnetError, Scope.Scope>
declare function withFeePayer(
  chain: TempoChain,
  account: LocalAccount | null
): Effect.Effect<SponsorChange, DevnetError.DevnetError, Scope.Scope>
```

## Getters

### classifyTransaction

Since 0.0.1. Stability: unstable.

Classifies a raw transaction into Tempo's payment or general lane.

```ts
declare function classifyTransaction(
  parameters: { readonly serializedTransaction: Hex }
): (chain: TempoChain) => Effect.Effect<TransactionClassification, DevnetError.DevnetError>
declare function classifyTransaction(
  chain: TempoChain,
  parameters: { readonly serializedTransaction: Hex }
): Effect.Effect<TransactionClassification, DevnetError.DevnetError>
```

### consensusIdentity

Since 0.0.1. Stability: unstable.

The chain's development consensus identity.

```ts
declare function consensusIdentity(chain: TempoChain): Effect.Effect<ConsensusIdentity, DevnetError.DevnetError>
```

### feePayer

Since 0.0.1. Stability: unstable.

The account that sponsors this client's transactions, if one is set.

```ts
declare function feePayer(chain: TempoChain): Effect.Effect<LocalAccount | undefined, DevnetError.DevnetError>
```

### getFinalization

Since 0.0.1. Stability: unstable.

Returns the finalization certificate of a block height, or of the latest certified block.

**Gotchas**

Fails until the chain has finalized a block: mine one first.

```ts
declare function getFinalization(
  parameters?: { readonly height?: bigint | undefined }
): (chain: TempoChain) => Effect.Effect<CertifiedBlock, DevnetError.DevnetError>
declare function getFinalization(
  chain: TempoChain,
  parameters?: { readonly height?: bigint | undefined }
): Effect.Effect<CertifiedBlock, DevnetError.DevnetError>
```

## Models

### CertifiedBlock

Since 0.0.1. Stability: unstable.

A finalized block with its certificate, as Tempo's consensus RPC returns it.

```ts
type CertifiedBlock = Actions.CertifiedBlock
```

### ConsensusIdentity

Since 0.0.1. Stability: unstable.

The consensus identity of a Tempo chain, as anvil reports it.

```ts
type ConsensusIdentity = Actions.ConsensusIdentity
```

### CreateTokenParameters

Since 0.0.1. Stability: unstable.

The parameters of `createToken`.

```ts
type CreateTokenParameters = Parameters<typeof Actions.createToken>[1]
```

### SponsorChange

Since 0.0.1. Stability: unstable.

What `withFeePayer` replaced: the sponsor it restores when its scope closes.

```ts
interface SponsorChange {
  readonly previous: LocalAccount | undefined
}
```

### TempoChain

Since 0.0.1. Stability: unstable.

The handle of a Tempo chain.

```ts
type TempoChain = Chain.Handle<string, any> & { readonly family: "tempo" }
```

### TransactionClassification

Since 0.0.1. Stability: unstable.

How Tempo's payment-lane classifier sees a transaction.

```ts
type TransactionClassification = Actions.TransactionClassification
```

### Verbs

Since 0.0.1. Stability: unstable.

The Tempo verbs bound to one chain: `pay.tempo` on a Tempo chain's handle from `Devnet.chain`, the counterpart of
the Promise handle's `devnet.pay.tempo`.

```ts
interface Verbs {
  readonly fundFeeToken: (
    parameters: { readonly to: Address; readonly amount: bigint; readonly token?: Address | undefined }
  ) => Effect.Effect<{ readonly token: Address; readonly balance: bigint }, DevnetError.DevnetError>
  readonly setFeeTokenBalance: (
    parameters: { readonly address: Address; readonly amount: bigint; readonly token?: Address | undefined }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly setFeeToken: (
    parameters: { readonly account: Address; readonly token: Address }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly setValidatorFeeToken: (
    parameters: { readonly validator: Address; readonly token: Address }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly setFeeAmmLiquidity: (
    parameters: { readonly userToken: Address; readonly validatorToken: Address; readonly amount: bigint }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly createToken: (parameters: CreateTokenParameters) => Effect.Effect<Address, DevnetError.DevnetError>
  readonly getFinalization: (
    parameters?: { readonly height?: bigint | undefined }
  ) => Effect.Effect<CertifiedBlock, DevnetError.DevnetError>
  readonly classifyTransaction: (
    parameters: { readonly serializedTransaction: Hex }
  ) => Effect.Effect<TransactionClassification, DevnetError.DevnetError>
  readonly consensusIdentity: Effect.Effect<ConsensusIdentity, DevnetError.DevnetError>
  readonly rotateConsensusIdentity: Effect.Effect<ConsensusIdentity, DevnetError.DevnetError>
  readonly feePayer: Effect.Effect<LocalAccount | undefined, DevnetError.DevnetError>
  readonly withFeePayer: (
    account: LocalAccount | null
  ) => Effect.Effect<SponsorChange, DevnetError.DevnetError, Scope.Scope>
}
```
