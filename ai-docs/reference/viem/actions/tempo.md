# devnet/viem/actions/tempo

Tempo: TIP-20 balances, fee tokens, the fee AMM and the development consensus. On Tempo nodes only, under
`client.devnet.tempo`.

```ts
import { tempo } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Models](#models) · [Tempo](#tempo)

## Models

### CertifiedBlock

Since 0.0.1. Stability: unstable.

A finalized block with its certificate, as Tempo's consensus RPC returns it.

```ts
type CertifiedBlock = Readonly<Record<string, unknown>> & { readonly block: unknown }
```

### ConsensusIdentity

Since 0.0.1. Stability: unstable.

The development consensus identity of a Tempo node.

```ts
interface ConsensusIdentity {
  readonly identity: Hex
  readonly proposer: Hex
  readonly fromEpoch: number
  readonly epochLength: number
  readonly participants: number
  readonly quorum: number
}
```

**Members**

- `identity`: The compressed BLS12-381 G2 public key.
- `proposer`: The committee's ed25519 proposer key.

### TransactionClassification

Since 0.0.1. Stability: unstable.

How Tempo's payment-lane classifier sees a transaction.

```ts
interface TransactionClassification {
  readonly lane: "payment" | "general"
  readonly payment: boolean
  readonly reason?: "not_tempo" | "t5_not_active" | "unsupported_transaction_type" | "not_payment_lane" | undefined
}
```

## Tempo

### classifyTransaction

Since 0.0.1. Stability: unstable.

Classifies a raw transaction into Tempo's payment or general lane.

```ts
declare function classifyTransaction(
  client: Client,
  parameters: { readonly serializedTransaction: Hex }
): Promise<TransactionClassification>
```

### consensusIdentity

Since 0.0.1. Stability: unstable.

Returns the node's development consensus identity.

```ts
declare function consensusIdentity(client: Client): Promise<ConsensusIdentity>
```

### createToken

Since 0.0.1. Stability: unstable.

Creates a native TIP-20 token at `address`, with optional initial mints, and returns its address.

```ts
declare function createToken(
  client: Client,
  parameters: {
    readonly address: Address
    readonly name: string
    readonly symbol: string
    readonly currency: string
    readonly quoteToken: Address
    readonly admin: Address
    readonly mint?: ReadonlyArray<{ readonly to: Address; readonly amount: bigint }> | undefined
  }
): Promise<Address>
```

### dealTip20

Since 0.0.1. Stability: unstable.

Sets an address's balance of a TIP-20 token.

```ts
declare function dealTip20(
  client: Client,
  parameters: { readonly token: Address; readonly to: Address; readonly amount: bigint }
): Promise<void>
```

### fundFeeToken

Since 0.0.1. Stability: unstable.

Adds `amount` (base units; TIP-20 tokens have 6 decimals) to an address's fee-token balance without a
transaction, and returns the new balance. The token is the chain's fee token (PathUSD by default) unless named.
The token's `totalSupply` is not changed.

```ts
declare function fundFeeToken(
  client: Client,
  parameters: { readonly to: Address; readonly amount: bigint; readonly token?: Address | undefined }
): Promise<{ readonly token: Address; readonly balance: bigint }>
```

### getFeePayer

Since 0.0.1. Stability: unstable.

The account `setFeePayer` set, or `undefined`.

```ts
declare function getFeePayer(client: Client): LocalAccount | undefined
```

### getFinalization

Since 0.0.1. Stability: unstable.

Returns the finalization certificate of a block height, or of the latest certified block.

**Gotchas**

Fails with code 503 until the node has finalized a block.

```ts
declare function getFinalization(
  client: Client,
  parameters?: { readonly height?: bigint | undefined }
): Promise<CertifiedBlock>
```

### getLatest

Since 0.0.1. Stability: unstable.

Returns the latest finalized and notarized blocks, `null` before the first.

```ts
declare function getLatest(
  client: Client
): Promise<{ readonly finalized: CertifiedBlock | null; readonly notarized: CertifiedBlock | null }>
```

### rotateConsensusIdentity

Since 0.0.1. Stability: unstable.

Schedules a new development consensus identity and returns it.

```ts
declare function rotateConsensusIdentity(client: Client): Promise<ConsensusIdentity>
```

### setFeeAmmLiquidity

Since 0.0.1. Stability: unstable.

Mints fee AMM liquidity for a pair of user and validator fee tokens.

```ts
declare function setFeeAmmLiquidity(
  client: Client,
  parameters: { readonly userToken: Address; readonly validatorToken: Address; readonly amount: bigint }
): Promise<void>
```

### setFeePayer

Since 0.0.1. Stability: unstable.

Has `account` pay the fees of this chain's transactions, signed client-side: every transaction that does not
choose its fee payer, and those asking for one (`feePayer: true`). `null` hands sponsorship back to the node's
`--tempo.fee-payer`, which signs only `feePayer: true` transactions.

```ts
declare function setFeePayer(client: Client, parameters: { readonly account: LocalAccount | null }): void
```

### setFeeToken

Since 0.0.1. Stability: unstable.

Sets the token an account pays fees in.

```ts
declare function setFeeToken(
  client: Client,
  parameters: { readonly account: Address; readonly token: Address }
): Promise<void>
```

### setFeeTokenBalance

Since 0.0.1. Stability: unstable.

Sets an address's fee-token balance exactly, without a transaction: the chain's fee token unless `token` is named.

```ts
declare function setFeeTokenBalance(
  client: Client,
  parameters: { readonly address: Address; readonly amount: bigint; readonly token?: Address | undefined }
): Promise<void>
```

### setValidatorFeeToken

Since 0.0.1. Stability: unstable.

Sets the token a validator receives fees in.

```ts
declare function setValidatorFeeToken(
  client: Client,
  parameters: { readonly validator: Address; readonly token: Address }
): Promise<void>
```

### signRawTransaction

Since 0.0.1. Stability: unstable.

Signs a raw Tempo transaction as the node's fee payer, without sending it, and returns the signed transaction.

```ts
declare function signRawTransaction(client: Client, parameters: { readonly serializedTransaction: Hex }): Promise<Hex>
```
