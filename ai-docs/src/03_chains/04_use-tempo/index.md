# Testing applications on Tempo

On Tempo a transaction can pay fees in a token. When you assert on a user's balance, account for both the asset
the user sends and the token used for the fee.

Use a separate fee payer when testing sponsorship. Check the balances of both parties to see which account paid.

## Before you start

- devnet and anvil 1.10.1 installed. See [Installation](../../01_devnet/01_installation/index.md).
- A declaration you can add a chain to. See [Declare chains](../01_declare-chains/index.md).

## Declare a Tempo chain

Choose the token used to pay fees before funding the signer. A large balance in a different token can still
leave a transaction unable to pay for gas.

Use [`tempo()`](../../../reference/devnet.md#tempo) to include a Tempo chain.

```ts
// devnet.config.ts
import { defineDevnet, tempo } from "devnet"

export default defineDevnet({
  chains: {
    pay: tempo({ anvil: { tempo: { feePayer: { account: 9 } } } })
  }
})
```

A **Tempo chain** runs `anvil --network tempo` on hardfork `T14`, the one `"mainnet"` resolves to. It mines a
block every second of chain time and, unlike the other families, keeps a non-zero base fee.

Its client is viem's Tempo client. Transactions are Tempo transactions (type `0x76`) paid in a **fee token**, a
TIP-20 stablecoin with 6 decimals. The fee token is PathUSD (`0x20c0…0000`) unless `tempo({ feeToken })` names
another.

The `anvil.tempo` options set the fee payer anvil co-signs with (`feePayer`, the last dev account by default),
the blocks per consensus epoch (`epochLength`) and the consensus seed (`consensusSeed`). Each Tempo chain gets
its own consensus seed from its name, so two Tempo chains never share an identity.

## Fund accounts in fee tokens

An account needs a fee-token balance to send anything. Fund it with `devnet.pay.tempo.fundFeeToken`, which
writes the balance directly:

```ts
// fund.ts
import { createDevnet } from "devnet"
import { parseUnits } from "viem"
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts"
import config from "./devnet.config.ts"

await using devnet = await createDevnet(config)
const alice = privateKeyToAccount(generatePrivateKey())

const funded = await devnet.pay.tempo.fundFeeToken({ to: alice.address, amount: parseUnits("100", 6) })
console.log(funded)

const { receipt } = await devnet.pay.send({ account: alice, to: devnet.pay.accounts[1]!.address, value: 0n })
console.log(receipt.status, receipt.type)
```

```text
{
  token: '0x20c0000000000000000000000000000000000000',
  balance: 100000000n
}
success 0x76
```

`fundFeeToken` adds `amount` to the balance and returns the new one, without a transaction or a block. The
token's `totalSupply` does not change.

The other fee-token verbs also change state without a transaction:

| Verb                 | What it does                                                         |
| -------------------- | -------------------------------------------------------------------- |
| `fundFeeToken`       | Adds to an address's fee-token balance (`token` to pick another one) |
| `setFeeTokenBalance` | Sets an address's fee-token balance exactly                          |
| `setFeeToken`        | Sets the token an account pays fees in                               |

`devnet.accounts.derive(label)` funds the chain's fee token as well: 100 tokens by default, or `{ fund: {
feeToken } }` in base units.

## Sponsor fees

`withFeePayer(account)` has `account` pay the fees of every transaction the chain's client sends, until it is
disposed. The client signs for the sponsor itself, so an account that holds no fee token can send:

```ts
// sponsor.ts
import { createDevnet } from "devnet"
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts"
import config from "./devnet.config.ts"

await using devnet = await createDevnet(config)
const broke = privateKeyToAccount(generatePrivateKey())
const sponsor = devnet.pay.accounts[1]!

{
  await using _sponsored = await devnet.pay.tempo.withFeePayer(sponsor)
  const { receipt } = await devnet.pay.send({ account: broke, to: sponsor.address, value: 0n })
  console.log(receipt.status, (await devnet.pay.tempo.feePayer())?.address)
}
console.log(await devnet.pay.tempo.feePayer())
```

```text
success 0x70997970C51812dc3A010C7d01b50e0d17dc79C8
undefined
```

Leaving the block restores the previous sponsor, and `withFeePayer(null)` sends unsponsored until it is
disposed. A revert of the devnet restores the sponsor that was set when the snapshot was taken.

A transaction can also ask anvil to co-sign as its fee payer with `feePayer: true`, as in
`devnet.pay.client.token.transferSync({ token, to, amount, feePayer: true })`. anvil signs with
`anvil.tempo.feePayer`, so that account must be a dev account anvil holds the key for.

## Create TIP-20 tokens

`createToken` creates a native TIP-20 token at an address you choose, without a transaction, and returns its
address:

```ts
// token.ts
import { createDevnet } from "devnet"
import { parseUnits } from "viem"
import config from "./devnet.config.ts"

await using devnet = await createDevnet(config)
const [admin, alice] = devnet.pay.accounts

const token = await devnet.pay.tempo.createToken({
  address: "0x20c0000000000000000000000000000000000def",
  name: "Test Dollar",
  symbol: "TUSD",
  currency: "USD",
  quoteToken: "0x20c0000000000000000000000000000000000000",
  admin: admin!.address,
  mint: [{ to: alice!.address, amount: parseUnits("5", 6) }]
})
// => "0x20c0000000000000000000000000000000000def"
```

viem's Tempo actions work against the chain's client unchanged: `client.token`, `client.fee`, `client.amm`,
`client.accessKey` and the rest. Expiring nonces are dated on chain time, so they keep working after
`devnet.clock.advance`.

## Set validator fee tokens and fee AMM liquidity

A validator can receive fees in another token than the user pays in. The fee AMM converts between the two, so a
test of that path needs both settings:

```ts
// fees.ts
import { createDevnet } from "devnet"
import { parseUnits } from "viem"
import config from "./devnet.config.ts"

const pathUsd = "0x20c0000000000000000000000000000000000000"
const alphaUsd = "0x20c0000000000000000000000000000000000001"

await using devnet = await createDevnet(config)
const validator = devnet.pay.accounts[5]!.address

await devnet.pay.tempo.setValidatorFeeToken({ validator, token: alphaUsd })
await devnet.pay.tempo.setFeeAmmLiquidity({
  userToken: alphaUsd,
  validatorToken: pathUsd,
  amount: parseUnits("1000", 6)
})
```

`setValidatorFeeToken` sets the token `validator` receives fees in. `setFeeAmmLiquidity` mints `amount` of
liquidity into the pool of a user token and a validator token. Neither sends a transaction.

## Read consensus state

A Tempo chain on anvil runs a development consensus with one participant. Four verbs read it:

```ts
// consensus.ts
import { createDevnet } from "devnet"
import { encodeFunctionData, erc20Abi, parseUnits } from "viem"
import config from "./devnet.config.ts"

await using devnet = await createDevnet(config)
const [alice, bob] = devnet.pay.accounts

const identity = await devnet.pay.tempo.consensusIdentity()
console.log(identity.fromEpoch, identity.epochLength, identity.participants, identity.quorum)

await devnet.pay.mine()
const finalized = await devnet.pay.tempo.getFinalization()
console.log(Object.keys(finalized))

const serializedTransaction = await alice!.signTransaction!({
  chainId: devnet.pay.chainId,
  type: "eip1559",
  nonce: 0,
  gas: 100_000n,
  maxFeePerGas: 1n,
  maxPriorityFeePerGas: 1n,
  to: "0x20c0000000000000000000000000000000000000",
  data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [bob!.address, parseUnits("1", 6)] })
})
console.log(await devnet.pay.tempo.classifyTransaction({ serializedTransaction }))
```

```text
0 21600 1 1
[ 'epoch', 'view', 'digest', 'certificate', 'block' ]
{ lane: 'payment', payment: true }
```

- `consensusIdentity` returns the BLS public key (`identity`), the proposer key, the epoch it applies from, the epoch
  length, and the committee's size and quorum.
- `rotateConsensusIdentity` schedules a new identity for a later epoch and returns it.
- `getFinalization({ height })` returns the finalization certificate of a block height, or of the latest certified
  block without `height`.
- `classifyTransaction` tells whether a signed transaction goes to the payment lane or the general lane, with a
  `reason` when it is not a payment: a TIP-20 transfer is a payment, a plain value transfer is not.

## Using Effect

The same verbs are the [`Tempo`](../../../reference/effect/Tempo.md) module, and `pay.tempo` on the chain's handle:

```ts
// program.ts
import { Chain, Devnet, Tempo } from "devnet/effect"
import { Effect } from "effect"
import { parseUnits } from "viem"
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts"

class Local extends Devnet.make("local").add({ pay: Chain.tempo() }) {}

export const program = Effect.scoped(Effect.gen(function*() {
  const pay = yield* Devnet.chain(Local, "pay")
  const broke = privateKeyToAccount(generatePrivateKey())

  yield* pay.tempo.fundFeeToken({ to: pay.accounts[1]!.address, amount: parseUnits("100", 6) })
  yield* Tempo.withFeePayer(pay, pay.accounts[1]!)
  return yield* pay.send({ account: broke, to: pay.accounts[1]!.address, value: 0n })
}))
```

`Tempo.withFeePayer` is scoped: the previous sponsor comes back when the scope closes. On a chain of another
family the verbs are a type error, and fail with `Unsupported` at run time.

`devnet/viem` has the same actions as `client.devnet.tempo.*` for clients you create yourself.

## Run the real Tempo node in Docker

`tempo({ backend: tempoNode() })` runs the real Tempo node in a container instead of anvil's emulation:

```ts
// devnet.node.ts
import { defineDevnet, tempo } from "devnet"
import { tempoNode } from "devnet/docker"

export default defineDevnet({ chains: { pay: tempo({ backend: tempoNode() }) } })
```

The node runs chain id 1337 at hardfork T15, with anvil's first ten accounts funded. `fundFeeToken` funds
through the node's faucet (`tempo_fundAddress`), so the balance reaches at least the amount asked for.

The node has no anvil cheats, snapshots or clock control. `setBalance`, `snapshot`, `devnet.clock` and the other
Tempo verbs fail with `Unsupported` naming the `tempo-node` engine, so isolate its tests per file. See [Run chains and services in Docker](../../09_running/02_run-chains-and-services-in-docker/index.md) for the Docker setup.

## Common errors

### `Unsupported` from a Tempo verb

The chain is not a Tempo chain, or it runs on the real Tempo node, which has no anvil cheats. Call the verb on a
`tempo()` chain backed by anvil, and keep node tests to what the node supports.

### `InvalidConfig` at `anvil.tempo.feePayer`

The fee payer is not a dev account anvil holds a key for: an index past `accounts.count`, or an address outside
the dev accounts. Pick a dev account by index (`{ account: 9 }`) or by its address.

### `RpcFailed` with code 503 from `getFinalization`

The chain has not finalized a block yet. Mine one first with `devnet.pay.mine()`.

### A transaction fails for lack of fee tokens

The sender holds none of the chain's fee token. Fund it with `fundFeeToken`, derive it with
`devnet.accounts.derive`, or sponsor it with `withFeePayer`.

## Related guides

- [Save and load chain state](../05_save-and-load-chain-state/index.md): slim state files keep fee-token balances, users' fee
  tokens and access keys.
- [Move chain time](../07_move-chain-time/index.md)
- [Run chains and services in Docker](../../09_running/02_run-chains-and-services-in-docker/index.md)
- [`devnet/viem` Tempo actions](../../../reference/viem/actions/tempo.md)
