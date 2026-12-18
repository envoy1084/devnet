# devnet/viem/actions/opStack

OP Stack deposits on an L2 anvil: the unsigned `0x7E` deposit transaction op-node would derive from an L1
`TransactionDeposited` log, sent as is (`anvil -n optimism` and `-n base` accept it), so the L2 hash is the one viem's
`getL2TransactionHashes` predicts. On OP Stack and Base chains only, under `client.devnet`.

```ts
import { opStack } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](../../README.md) · [Guides](../../../README.md) · [Op-stack](#op-stack)

## Op-stack

### DepositFields

Since 0.0.1. Stability: unstable.

A deposit's fields: the source hash identifies it (op-node derives it from the L1 block hash and log index).

```ts
interface DepositFields {
  readonly sourceHash: Hex
  readonly from: Address
  readonly to: Address | null
  readonly mint: bigint
  readonly value: bigint
  readonly gas: bigint
  readonly data: Hex
  readonly isSystemTx?: boolean | undefined
}
```

**Members**

- `from`: The depositor, aliased by the portal when it is a contract.
- `to`: `null` creates a contract.
- `mint`: ETH minted to `from` on the L2 before the call.

### depositFromLog

Since 0.0.1. Stability: unstable.

The deposit an L1 `TransactionDeposited` log asks for, with the user-deposit source hash op-node computes.

```ts
declare function depositFromLog(log: DepositLog): DepositFields
```

### DepositLog

Since 0.0.1. Stability: unstable.

An L1 `TransactionDeposited` log, as viem's `extractTransactionDepositedLogs` decodes it.

```ts
interface DepositLog {
  readonly blockHash: Hex
  readonly logIndex: number
  readonly args: { readonly from: Address; readonly to: Address; readonly opaqueData: Hex }
}
```

### injectDeposit

Since 0.0.1. Stability: unstable.

Includes a deposit on this L2 now and returns its receipt (`type: "deposit"`). A deposit whose call reverts is
still included, with `status: "reverted"`, and still mints.

```ts
declare function injectDeposit(
  client: Client,
  parameters: { readonly log: DepositLog } | DepositFields
): Promise<TransactionReceipt>
```

**Example** (Relaying an L1 deposit by hand)

```ts
import { extractTransactionDepositedLogs } from "viem/op-stack"

declare const l1Receipt: import("viem").TransactionReceipt
declare const op: import("devnet/viem").DevnetClient & import("devnet/viem").OpDevnetActions

const [log] = extractTransactionDepositedLogs(l1Receipt)
const receipt = await op.devnet.injectDeposit({ log: log! })
```

### serializeDeposit

Since 0.0.1. Stability: unstable.

The serialized `0x7E` deposit transaction and its hash.

```ts
declare function serializeDeposit(deposit: DepositFields): { readonly serialized: Hex; readonly hash: Hex }
```
