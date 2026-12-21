# devnet/viem

devnet's viem layer, without Effect.

Every devnet chain has a real viem test client built from these pieces, and they work on their own with any
anvil: the devnet transport (no retries, an RPC log, a guard after the devnet stops), the per-family client
factory, `client.devnet.*` for the anvil methods viem has no action for, a `send` that decodes reverts, and an
ABI registry.

```ts
import { … } from "devnet/viem"
```

Since 0.0.1. Stability: unstable.

[API reference](README.md) · [Guides](../README.md) · [Modules](#modules) · [Actions](#actions) · [Constants](#constants) · [Constructors](#constructors) · [Decorators](#decorators) · [Errors](#errors) · [Getters](#getters) · [Guards](#guards) · [Models](#models) · [Utils](#utils)

## Modules

- [`opStack`](viem/actions/opStack.md): The OP Stack actions behind `client.devnet.injectDeposit`, standalone: `opStack.injectDeposit(client, …)`, and the deposit helpers the relayer uses.
- [`tempo`](viem/actions/tempo.md): The Tempo actions behind `client.devnet.tempo`, standalone: `tempo.dealTip20(client, …)`.

## Actions

### addBalance

Since 0.0.1. Stability: unstable.

Adds `value` wei to an address's balance.

```ts
declare function addBalance(
  client: Client,
  parameters: { readonly address: Address; readonly value: bigint }
): Promise<void>
```

Re-exported from [`devnet/viem/actions/balances`](viem/actions/balances.md#addbalance).

### callBundle

Since 0.0.1. Stability: unstable.

Simulates signed transactions as a Flashbots-style bundle in block `blockNumber`, on the state of `stateBlock`
(`"latest"` by default).

```ts
declare function callBundle(
  client: Client,
  parameters: {
    readonly transactions: ReadonlyArray<Hex>
    readonly blockNumber: bigint
    readonly stateBlock?: BlockTag | bigint | undefined
    readonly timestamp?: bigint | undefined
  }
): Promise<CallBundleResult>
```

Re-exported from [`devnet/viem/actions/simulation`](viem/actions/simulation.md#callbundle).

### callMany

Since 0.0.1. Stability: unstable.

Runs bundles of calls in order, each seeing the state the previous calls left, and returns one result per call.

**Details**

`context` picks the starting state: a block and, optionally, how many of its transactions to apply first.
`stateOverride` is in RPC form (hex quantities).

```ts
declare function callMany(
  client: Client,
  parameters: {
    readonly bundles: ReadonlyArray<{ readonly transactions: ReadonlyArray<TransactionRequest> }>
    readonly context?: {
      readonly block?: BlockTag | bigint | undefined
      readonly transactionIndex?: number | undefined
    }
    readonly stateOverride?: RpcStateOverride | undefined
  }
): Promise<ReadonlyArray<ReadonlyArray<CallManyResult>>>
```

Re-exported from [`devnet/viem/actions/simulation`](viem/actions/simulation.md#callmany).

### clearTxpool

Since 0.0.1. Stability: unstable.

Empties the transaction pool.

```ts
declare function clearTxpool(client: Client): Promise<void>
```

Re-exported from [`devnet/viem/actions/pool`](viem/actions/pool.md#cleartxpool).

### dealErc20

Since 0.0.1. Stability: unstable.

Sets an address's balance of an ERC-20 token.

**Details**

anvil finds the token's balance storage slot itself.

**Gotchas**

Tokens whose balances are not a plain mapping (rebasing tokens, some proxies) fail with "no slot found".

```ts
declare function dealErc20(
  client: Client,
  parameters: { readonly token: Address; readonly to: Address; readonly amount: bigint }
): Promise<void>
```

Re-exported from [`devnet/viem/actions/balances`](viem/actions/balances.md#dealerc20).

### decodeLogs

Since 0.0.1. Stability: unstable.

Decodes logs with the registry (each log's address's ABI, then every registered ABI) and the ABIs passed; a log
nothing decodes keeps its raw fields.

```ts
declare function decodeLogs(
  client: Client | undefined,
  logs: ReadonlyArray<Log>,
  parameters?: { readonly abis?: ReadonlyArray<Abi> | undefined }
): ReadonlyArray<DecodedLog>
```

Re-exported from [`devnet/viem/decode`](viem/decode.md#decodelogs).

### decodeRevert

Since 0.0.1. Stability: unstable.

Decodes the revert in an error's cause chain, or revert data itself: `decodeRevertData`'s order, then, with
`lookup`, the signatures a database has for the selector. `undefined` when there is no revert data anywhere.

```ts
declare function decodeRevert(
  errorOrData: unknown,
  parameters?: DecodeParameters & { readonly lookup?: SignatureLookup | undefined }
): Promise<DecodedRevert | undefined>
```

Re-exported from [`devnet/viem/decode`](viem/decode.md#decoderevert).

### deployArtifact

Since 0.0.1. Stability: unstable.

Deploys an artifact, linking `libraries` first, and returns a viem contract instance. With `salt`, it deploys
through the deterministic deployer instead. A reverting constructor rejects with the revert decoded.

```ts
declare function deployArtifact<
  const abi extends Abi,
  chain extends Chain | undefined,
  account extends Account | undefined
>(
  client: Client<Transport, chain, account>,
  parameters: DeployArtifactParameters<abi>
): Promise<DeployArtifactReturnType<abi, Client<Transport, chain, account>>>
```

Re-exported from [`devnet/viem/actions/deploy`](viem/actions/deploy.md#deployartifact).

### deterministicDeploy

Since 0.0.1. Stability: unstable.

Deploys an artifact through the deterministic deployer: the address depends only on the deployer, the salt and the
init code, so it is the same on every chain. Code already there is kept (`deployed: false`), which makes it
idempotent on forks and loaded states. Fails with `DeployError` when the deployer is missing or no code appears.

```ts
declare function deterministicDeploy<const abi extends Abi>(
  client: Client,
  parameters: {
    readonly artifact: Artifact<abi>
    readonly args?: ContractConstructorArgs<abi> | undefined
    readonly salt: Hex
    readonly deployer?: Address | undefined
    readonly libraries?: Libraries | undefined
    readonly label?: string | undefined
    readonly account?: Account | Address | undefined
    readonly gas?: bigint | undefined
  }
): Promise<{ readonly address: Address; readonly deployed: boolean; readonly hash: Hash | undefined }>
```

Re-exported from [`devnet/viem/actions/deploy`](viem/actions/deploy.md#deterministicdeploy).

### dropAllTransactions

Since 0.0.1. Stability: unstable.

Removes every pending transaction.

```ts
declare function dropAllTransactions(client: Client): Promise<void>
```

Re-exported from [`devnet/viem/actions/pool`](viem/actions/pool.md#dropalltransactions).

### dumpState

Since 0.0.1. Stability: unstable.

Returns the chain's state as gzipped JSON, with its historical states when `preserveHistorical` is set.

```ts
declare function dumpState(
  client: Client,
  parameters?: { readonly preserveHistorical?: boolean | undefined }
): Promise<Hex>
```

Re-exported from [`devnet/viem/actions/lifecycle`](viem/actions/lifecycle.md#dumpstate).

### etchArtifact

Since 0.0.1. Stability: unstable.

Writes an artifact's runtime code (linked) at an address without running its constructor: no transaction, no
block. An artifact with immutables is refused (the constructor would set them) unless `immutables: "zero"`, which
keeps them zero.

```ts
declare function etchArtifact(
  client: Client,
  parameters: {
    readonly address: Address
    readonly artifact: Artifact
    readonly libraries?: Libraries | undefined
    readonly immutables?: "reject" | "zero" | undefined
    readonly label?: string | undefined
  }
): Promise<void>
```

Re-exported from [`devnet/viem/actions/deploy`](viem/actions/deploy.md#etchartifact).

### findErc20BalanceSlot

Since 0.0.1. Stability: unstable.

Finds the storage slot holding `holder`'s balance of `token`.

**Details**

The slots `balanceOf(holder)` reads (from `eth_createAccessList`) are the candidates; each is tried with an
`eth_call` that overrides it with a marker value, so nothing is written. The slot whose override `balanceOf`
returns (or returns in its low bits, for packed balances) is the balance. Proxies work: the slot is in the proxy's
storage. Returns `undefined` when no storage word holds the balance, as for rebasing tokens.

```ts
declare function findErc20BalanceSlot(
  client: Client,
  parameters: { readonly token: Address; readonly holder: Address; readonly blockTag?: BlockTag | undefined }
): Promise<Erc20BalanceLocation | undefined>
```

Re-exported from [`devnet/viem/actions/findErc20BalanceSlot`](viem/actions/findErc20BalanceSlot.md#finderc20balanceslot).

### fundErc20

Since 0.0.1. Stability: unstable.

Sets `to`'s balance of `token` to exactly `amount`, without a transaction or a block.

**Details**

Strategies, in order, each verified with `balanceOf`: the layout found earlier for this token; devnet's own slot
discovery (`findErc20BalanceSlot`), which handles Vyper's mapping order, proxies and packed balances, keeping the
other bits of a packed word; anvil's `anvil_dealERC20`; and finally `mint`, when given, for tokens with no balance
word (rebasing shares).

**Gotchas**

`totalSupply` is not changed by a slot write.

```ts
declare function fundErc20(
  client: Client,
  parameters: {
    readonly token: Address
    readonly to: Address
    readonly amount: bigint
    readonly mint?: ((amount: bigint) => Promise<unknown>) | undefined
  }
): Promise<{ readonly strategy: FundingStrategy }>
```

Re-exported from [`devnet/viem/actions/fundErc20`](viem/actions/fundErc20.md#funderc20).

### getBlobByHash

Since 0.0.1. Stability: unstable.

Returns the blob with a versioned hash, or `null` when the node has none.

```ts
declare function getBlobByHash(client: Client, parameters: { readonly hash: Hash }): Promise<Hex | null>
```

Re-exported from [`devnet/viem/actions/introspection`](viem/actions/introspection.md#getblobbyhash).

### getBlobsByTransactionHash

Since 0.0.1. Stability: unstable.

Returns the blobs of a transaction, or `null` when it has none.

```ts
declare function getBlobsByTransactionHash(
  client: Client,
  parameters: { readonly hash: Hash }
): Promise<ReadonlyArray<Hex> | null>
```

Re-exported from [`devnet/viem/actions/introspection`](viem/actions/introspection.md#getblobsbytransactionhash).

### getGenesisTime

Since 0.0.1. Stability: unstable.

Returns the genesis block's timestamp, in seconds.

```ts
declare function getGenesisTime(client: Client): Promise<bigint>
```

Re-exported from [`devnet/viem/actions/time`](viem/actions/time.md#getgenesistime).

### getIntervalMining

Since 0.0.1. Stability: unstable.

Returns the interval mining period in seconds, or `null` when interval mining is off.

```ts
declare function getIntervalMining(client: Client): Promise<number | null>
```

Re-exported from [`devnet/viem/actions/mining`](viem/actions/mining.md#getintervalmining).

### getLastBlockWallTime

Since 0.0.1. Stability: unstable.

Returns when, on the wall clock, the last block was mined, in milliseconds.

```ts
declare function getLastBlockWallTime(client: Client): Promise<bigint>
```

Re-exported from [`devnet/viem/actions/time`](viem/actions/time.md#getlastblockwalltime).

### getMiningPaused

Since 0.0.1. Stability: unstable.

Returns whether mining is paused.

```ts
declare function getMiningPaused(client: Client): Promise<boolean>
```

Re-exported from [`devnet/viem/actions/mining`](viem/actions/mining.md#getminingpaused).

### getTxpoolContentFrom

Since 0.0.1. Stability: unstable.

Returns the pending and queued transactions of one sender.

```ts
declare function getTxpoolContentFrom(
  client: Client,
  parameters: { readonly address: Address }
): Promise<TxpoolContentFrom>
```

Re-exported from [`devnet/viem/actions/pool`](viem/actions/pool.md#gettxpoolcontentfrom).

### impersonate

Since 0.0.1. Stability: unstable.

Impersonates an address: transactions from it are signed by the node.

**Details**

Impersonations of one address are counted, so nested ones stop only when the outermost is disposed. Unlike
Foundry's `prank`, the impersonated address is a real sender: it is `tx.origin` too, and pays the gas.

```ts
declare function impersonate(client: Client, parameters: { readonly address: Address }): Promise<ImpersonatedAccount>
```

Re-exported from [`devnet/viem/actions/impersonation`](viem/actions/impersonation.md#impersonate).

**Example** (Sending from a keyless address)

```ts
import { impersonate } from "devnet/viem"

await using whale = await impersonate(client, { address: "0x…" })
await client.sendTransaction({ account: whale, to: "0x…", value: 1n })
```

### impersonateSignature

Since 0.0.1. Stability: unstable.

Makes the node accept a signature as if `address` had made it.

```ts
declare function impersonateSignature(
  client: Client,
  parameters: { readonly signature: Hex; readonly address: Address }
): Promise<void>
```

Re-exported from [`devnet/viem/actions/impersonation`](viem/actions/impersonation.md#impersonatesignature).

### label

Since 0.0.1. Stability: unstable.

Names an address in the chain's ABI registry, with its ABI when given, so traces, logs and reverts that touch it are
decoded and labelled.

```ts
declare function label(
  client: Client,
  parameters: { readonly address: Address; readonly label: string; readonly abi?: Abi | undefined }
): void
```

Re-exported from [`devnet/viem/actions/deploy`](viem/actions/deploy.md#label).

### metadata

Since 0.0.1. Stability: unstable.

Returns the node's identity: its version, instance id, head and snapshots.

```ts
declare function metadata(client: Client): Promise<AnvilMetadata>
```

Re-exported from [`devnet/viem/actions/introspection`](viem/actions/introspection.md#metadata).

### mineAt

Since 0.0.1. Stability: unstable.

Mines one block at exactly `timestamp` (seconds).

```ts
declare function mineAt(client: Client, parameters: { readonly timestamp: bigint }): Promise<void>
```

Re-exported from [`devnet/viem/actions/mining`](viem/actions/mining.md#mineat).

### mineDetailed

Since 0.0.1. Stability: unstable.

Mines `blocks` blocks (1 by default), the first at `timestamp` when given, and returns them.

```ts
declare function mineDetailed(
  client: Client,
  parameters?: { readonly blocks?: number | undefined; readonly timestamp?: bigint | undefined }
): Promise<ReadonlyArray<Block>>
```

Re-exported from [`devnet/viem/actions/mining`](viem/actions/mining.md#minedetailed).

### nodeInfo

Since 0.0.1. Stability: unstable.

Returns the node's configuration and head.

```ts
declare function nodeInfo(client: Client): Promise<AnvilNodeInfo>
```

Re-exported from [`devnet/viem/actions/introspection`](viem/actions/introspection.md#nodeinfo).

### removePoolTransactions

Since 0.0.1. Stability: unstable.

Removes the pending transactions of one sender.

```ts
declare function removePoolTransactions(client: Client, parameters: { readonly sender: Address }): Promise<void>
```

Re-exported from [`devnet/viem/actions/pool`](viem/actions/pool.md#removepooltransactions).

### reorg

Since 0.0.1. Stability: unstable.

Replaces the last `depth` blocks with new ones holding `transactions`, each a signed transaction or a request
the node signs, placed in the block at `block` (0 is the first new block).

```ts
declare function reorg(
  client: Client,
  parameters: {
    readonly depth: number
    readonly transactions?:
      | ReadonlyArray<{ readonly transaction: Hex | RpcTransactionRequest; readonly block: number }>
      | undefined
  }
): Promise<void>
```

Re-exported from [`devnet/viem/actions/lifecycle`](viem/actions/lifecycle.md#reorg).

### resend

Since 0.0.1. Stability: unstable.

Replaces a pending transaction, found by its sender and nonce, with one at a new gas price and limit, and returns
the new hash.

**Gotchas**

`request.nonce` is required: anvil finds the pending transaction by it.

```ts
declare function resend(
  client: Client,
  parameters: {
    readonly request: NodeSignedTransactionRequest & { readonly nonce: number }
    readonly gasPrice?: bigint | undefined
    readonly gas?: bigint | undefined
  }
): Promise<Hash>
```

Re-exported from [`devnet/viem/actions/sends`](viem/actions/sends.md#resend).

### rollback

Since 0.0.1. Stability: unstable.

Removes the last `depth` blocks (1 by default).

```ts
declare function rollback(client: Client, parameters?: { readonly depth?: number | undefined }): Promise<void>
```

Re-exported from [`devnet/viem/actions/lifecycle`](viem/actions/lifecycle.md#rollback).

### send

Since 0.0.1. Stability: unstable.

Sends a transaction and returns its receipt, throwing `TransactionRevertedError` when it reverts.

**Details**

The transaction is sent with `eth_sendRawTransactionSync` (local accounts) or `eth_sendTransactionSync`
(impersonated and unlocked addresses), so the receipt comes back in the same request, without polling. On a
revert, the transaction is traced and the deepest failing call is decoded with the client's ABI registry, so the
error names the contract, the function and the custom error that actually reverted, not just the outer call.
A request without fees tips the node's own tip (its gas price over the pending base fee) and caps the fee at
twice the pending base fee plus that tip, so it works on chains with L2-like fees; fees you pass are kept.

**Gotchas**

In manual mining mode nothing mines the transaction: pass `mine: "now"`, or `send` throws `DevnetActionError`
with kind `"NotMined"` after `timeout`. The gas is viem's estimate: a transaction that reverts fails the estimate,
with viem's error, before it is sent, so pass `gas` to send one that reverts. anvil can also estimate too low for
code that branches on `gasleft()`.

```ts
declare function send(client: Client, parameters: SendParameters): Promise<SendReturnType>
```

Re-exported from [`devnet/viem/actions/send`](viem/actions/send.md#send).

**Example** (Sending and reading the revert)

```ts
import { send, TransactionRevertedError } from "devnet/viem"

try {
  await send(client, { to: vault, data })
} catch (error) {
  if (error instanceof TransactionRevertedError) console.log(error.frame?.errorName)
}
```

### sendRawTransactionConditional

Since 0.0.1. Stability: unstable.

Sends a signed transaction that the node should accept only when `conditions` hold, and returns its hash.

**Gotchas**

anvil 1.10.1 parses the conditions but does not check them: the transaction is sent as by
`eth_sendRawTransaction`. Test the conditional path against a node that enforces EIP-7796.

```ts
declare function sendRawTransactionConditional(
  client: Client,
  parameters: { readonly serializedTransaction: Hex; readonly conditions: TransactionConditions }
): Promise<Hash>
```

Re-exported from [`devnet/viem/actions/sends`](viem/actions/sends.md#sendrawtransactionconditional).

### sendTransactionSync

Since 0.0.1. Stability: unstable.

Sends a transaction the node signs and returns its receipt once mined, in one request.

**When to use**

Use when the sender is impersonated or unlocked: viem's own `sendTransactionSync` polls for their receipts. For local
accounts, viem's `sendTransactionSync` already takes the one-request path.

```ts
declare function sendTransactionSync(
  client: Client,
  transaction: NodeSignedTransactionRequest
): Promise<TransactionReceipt>
```

Re-exported from [`devnet/viem/actions/sends`](viem/actions/sends.md#sendtransactionsync).

### setAutoImpersonate

Since 0.0.1. Stability: unstable.

Turns automatic impersonation of every sender on or off.

```ts
declare function setAutoImpersonate(client: Client, parameters: { readonly enabled: boolean }): Promise<void>
```

Re-exported from [`devnet/viem/actions/impersonation`](viem/actions/impersonation.md#setautoimpersonate).

### setChainId

Since 0.0.1. Stability: unstable.

Changes the node's chain id.

**Gotchas**

The client's `chain.id` does not change; transactions signed for the old id are rejected.

```ts
declare function setChainId(client: Client, parameters: { readonly id: number }): Promise<void>
```

Re-exported from [`devnet/viem/actions/blockEnv`](viem/actions/blockEnv.md#setchainid).

### setErc20Allowance

Since 0.0.1. Stability: unstable.

Sets the ERC-20 allowance `owner` gives `spender`.

```ts
declare function setErc20Allowance(
  client: Client,
  parameters: { readonly token: Address; readonly owner: Address; readonly spender: Address; readonly amount: bigint }
): Promise<void>
```

Re-exported from [`devnet/viem/actions/balances`](viem/actions/balances.md#seterc20allowance).

### setMiningPaused

Since 0.0.1. Stability: unstable.

Pauses or resumes every kind of mining.

```ts
declare function setMiningPaused(client: Client, parameters: { readonly paused: boolean }): Promise<void>
```

Re-exported from [`devnet/viem/actions/mining`](viem/actions/mining.md#setminingpaused).

### setNextBlockParentBeaconBlockRoot

Since 0.0.1. Stability: unstable.

Sets the parent beacon block root of the next block.

```ts
declare function setNextBlockParentBeaconBlockRoot(client: Client, parameters: { readonly root: Hex }): Promise<void>
```

Re-exported from [`devnet/viem/actions/blockEnv`](viem/actions/blockEnv.md#setnextblockparentbeaconblockroot).

### setNextBlockPrevRandao

Since 0.0.1. Stability: unstable.

Sets `block.prevrandao` of the next block.

```ts
declare function setNextBlockPrevRandao(client: Client, parameters: { readonly value: Hex }): Promise<void>
```

Re-exported from [`devnet/viem/actions/blockEnv`](viem/actions/blockEnv.md#setnextblockprevrandao).

### setTime

Since 0.0.1. Stability: unstable.

Sets the node's clock to `timestamp` (seconds) and returns the offset from the wall clock, in seconds.

```ts
declare function setTime(client: Client, parameters: { readonly timestamp: bigint }): Promise<bigint>
```

Re-exported from [`devnet/viem/actions/time`](viem/actions/time.md#settime).

### simulateAt

Since 0.0.1. Stability: unstable.

Runs calls as if in the next block at a chosen time (`eth_simulateV1` with a block time override), without
mining, changing state or moving the clock.

**When to use**

Use to check what a contract does after a deadline or a lock expires, instead of moving every chain's clock and
reverting.

**Gotchas**

The time must be after the latest block's (`DevnetActionError` with kind `"InvalidParameters"` otherwise), since
`eth_simulateV1` only simulates blocks that follow it.

```ts
declare function simulateAt<const calls extends ReadonlyArray<unknown>>(
  client: Client,
  options: SimulateAtOptions<calls>
): Promise<SimulateAtResult<calls>>
```

Re-exported from [`devnet/viem/actions/simulateAt`](viem/actions/simulateAt.md#simulateat).

**Example** (A lock checked an hour from now)

```ts
import { simulateAt } from "devnet/viem"

const [result] = await simulateAt(client, {
  advance: 3600n,
  calls: [{ to: lock, abi: lockAbi, functionName: "check" }]
})
```

### traceCall

Since 0.0.1. Stability: unstable.

Returns the call tree of a call run on the state of `block` (`"latest"` by default), without mining it, decoded
with the registry (and `abis`).

```ts
declare function traceCall(
  client: Client,
  parameters: {
    readonly request: TransactionRequest
    readonly block?: BlockTag | bigint | undefined
    readonly tracerConfig?: CallTracerConfig | undefined
    readonly stateOverride?: RpcStateOverride | undefined
    readonly abis?: ReadonlyArray<Abi> | undefined
  }
): Promise<CallTrace>
```

Re-exported from [`devnet/viem/actions/tracing`](viem/actions/tracing.md#tracecall).

### traceTransaction

Since 0.0.1. Stability: unstable.

Returns the call tree of a mined transaction, decoded with the registry (and `abis`). A node without the tracer
fails with `TraceUnavailableError`.

**Details**

Other tracers are reachable through `client.request({ method: "debug_traceTransaction", … })`, which
`DevnetRpcSchema` types.

```ts
declare function traceTransaction(
  client: Client,
  parameters: {
    readonly hash: Hash
    readonly tracerConfig?: CallTracerConfig | undefined
    readonly abis?: ReadonlyArray<Abi> | undefined
  }
): Promise<CallTrace>
```

Re-exported from [`devnet/viem/actions/tracing`](viem/actions/tracing.md#tracetransaction).

## Constants

### clientDefaults

Since 0.0.1. Stability: unstable.

The client settings of every devnet client: no caching, so a block number is never stale after a revert, and
50 ms polling instead of viem's 4 s on local chains.

```ts
declare const clientDefaults: { readonly cacheTime: 0; readonly pollingInterval: 50 }
```

Re-exported from [`devnet/viem/client`](viem/client.md#clientdefaults).

### deterministicDeployer

Since 0.0.1. Stability: unstable.

Arachnid's deterministic deployment proxy, which anvil installs on fresh chains.

```ts
declare const deterministicDeployer: Address
```

Re-exported from [`devnet/viem/actions/deploy`](viem/actions/deploy.md#deterministicdeployer).

### sourcifySignatureEndpoint

Since 0.0.1. Stability: unstable.

Sourcify's signature database, the default endpoint of `signatureLookup`.

```ts
const sourcifySignatureEndpoint = "https://api.4byte.sourcify.dev/signature-database/v1/lookup"
```

Re-exported from [`devnet/viem/signatures`](viem/signatures.md#sourcifysignatureendpoint).

### wellKnownErrorsAbi

Since 0.0.1. Stability: unstable.

Errors of widely used contracts, tried after the registry and the ABIs passed: OpenZeppelin v5's ERC-20, ERC-721,
ERC-1155, Ownable, AccessControl, SafeERC20, Address, ReentrancyGuard and Pausable errors, Solady's common errors,
and the ERC-4337 EntryPoint's.

```ts
declare const wellKnownErrorsAbi: Abi
```

Re-exported from [`devnet/viem/decode`](viem/decode.md#wellknownerrorsabi).

## Constructors

### createAbiRegistry

Since 0.0.1. Stability: unstable.

Creates an empty registry.

```ts
declare function createAbiRegistry(): AbiRegistry
```

Re-exported from [`devnet/viem/registry`](viem/registry.md#createabiregistry).

### createDevnetClient

Since 0.0.1. Stability: unstable.

Creates the client of a devnet chain.

**Details**

`family` adds the family's viem actions: OP Stack L2 actions for `opStack` and `base`, Tempo actions for `tempo`.
`l1: true` adds the OP Stack L1 actions (deposits, withdrawals) to a chain that OP chains settle on.

```ts
declare function createDevnetClient<
  const chain extends Chain,
  const F extends Family = "ethereum",
  const L1 extends boolean = false,
  account extends Account | undefined = undefined
>(
  parameters: {
    readonly chain: chain
    readonly transport: DevnetTransport
    readonly family?: F | undefined
    readonly l1?: L1 | undefined
    readonly account?: account | undefined
  }
): ClientFor<F, L1, chain, account>
```

Re-exported from [`devnet/viem/client`](viem/client.md#createdevnetclient).

**Example** (A client for an OP Stack chain)

```ts
import { createDevnetClient, devnetTransport, localChain, makeTransportHandle } from "devnet/viem"
import { optimism } from "viem/chains"

const rpcUrl = "http://127.0.0.1:8545"
const handle = makeTransportHandle({ rpcUrl, chain: "op", chainId: 901, family: "opStack" })
const client = createDevnetClient({
  chain: localChain(optimism, { id: 901, rpcUrl }),
  transport: devnetTransport(handle),
  family: "opStack"
})

await client.estimateL1Gas({ account: "0x…", to: "0x…" })
```

### createDevnetWallet

Since 0.0.1. Stability: unstable.

Creates a wallet for `account` that sends through `client`'s node.

**Details**

The wallet signs locally and sends with `eth_sendRawTransactionSync`, so a send answers once it is mined. It
answers `eth_accounts`, `eth_chainId`, `personal_sign`, `eth_signTypedData_v4`, `eth_sendTransaction` and the
EIP-5792 methods itself, refuses `eth_sign` and other `wallet_*` methods with 4200, and forwards the rest to the
node. `wallet_sendCalls` sends the bundle, one transaction per call in order, before it answers, so its status is
final at once and viem's `waitForCallsStatus` returns without polling. An atomic bundle runs inside an
`evm_snapshot` and is reverted when a call reverts: status 500, no receipts, no state change. A bundle that is
not atomic stops at the first failure and keeps what was mined (600, or 500 or 400 when nothing succeeded).

**Gotchas**

The node must mine on its own (automine, the default, or interval mining). A failed atomic bundle reverts
everything mined since it started: the wallet runs its own sends one at a time, but sends from other clients to
the chain meanwhile are reverted too. Each atomic bundle that succeeds leaves its `evm_snapshot` id unused.

```ts
declare function createDevnetWallet(
  client: Client<Transport, Chain>,
  parameters: DevnetWalletOptions & { readonly account: LocalAccount }
): DevnetWallet
```

Re-exported from [`devnet/viem/wallet`](viem/wallet.md#createdevnetwallet).

**Example** (Sending an atomic bundle with viem)

```ts
import { createDevnetWallet } from "devnet/viem"

const wallet = createDevnetWallet(client, { account, atomic: true })
const { id } = await wallet.client.sendCalls({ calls: [{ to: alice, value: 1n }, { to: bob, value: 2n }] })
const { status } = await wallet.client.waitForCallsStatus({ id })
// status === "success"
```

### createRpcLog

Since 0.0.1. Stability: unstable.

Creates an RPC log that keeps the last `size` calls (200 by default).

```ts
declare function createRpcLog(size?: number): RpcLog
```

Re-exported from [`devnet/viem/rpcLog`](viem/rpcLog.md#createrpclog).

### createSafeWallet

Since 0.0.1. Stability: unstable.

Deploys a Safe (or attaches to `address`) and creates a wallet that acts for it as Safe{Wallet} does over
WalletConnect.

**Details**

A new Safe is a proxy of the canonical singleton (the L2 one with `l2`) from the proxy factory, with the
compatibility fallback handler, deployed by the executor (the client's account unless `executor` is given). The
provider answers `eth_sendTransaction` with a proposal's `safeTxHash`, never a transaction hash, and serves
EIP-5792: `wallet_sendCalls` proposes the calls as one Safe transaction (a delegate call to MultiSendCallOnly for
two or more) and answers with its `safeTxHash` as the bundle id; `wallet_getCallsStatus` reports 100 until it is
executed, then 200, or 500 when the execution logged `ExecutionFailure`. Proposals take the Safe's nonces in
order. Each is confirmed by the first owner when proposed; `confirm` adds other owners' signatures (Safe's ECDSA
format, sorted by owner when executed). With `autoExecute`, a proposal executes as soon as it has the Safe's
threshold; otherwise `execute` runs it. Other requests go to the node; `personal_sign`, typed data and other
`wallet_*` methods are refused with 4200.

**Gotchas**

The Safe contracts must be on the chain: `safe({ chains, versions: ["1.4.1"] })` from `devnet/modules/safe`. A
proposal executes only at the Safe's current nonce, so an earlier pending one blocks it. With `safeTxGas` 0 (the
default), a failing call reverts the execution: `execute` throws and the proposal stays pending. The proposals live
in the wallet, so reverting the chain to a snapshot does not forget them.

```ts
declare function createSafeWallet(client: Client<Transport, Chain>, options: SafeWalletOptions): Promise<SafeWallet>
```

Re-exported from [`devnet/viem/safeWallet`](viem/safeWallet.md#createsafewallet).

**Example** (A 2-of-2 Safe that an app sends through)

```ts
import { createSafeWallet } from "devnet/viem"

const safe = await createSafeWallet(client, { owners: [alice, bob], threshold: 2, autoExecute: true })
const { id } = await safe.client.sendCalls({ calls: [{ to: carol, value: 1n }, { to: dave, value: 2n }] })
// The app sees a pending bundle until the second owner signs.
await safe.confirm(id as `0x${string}`, bob.address)
const { status } = await safe.client.waitForCallsStatus({ id })
// status === "success"
```

### devnetTransport

Since 0.0.1. Stability: unstable.

Creates the viem transport of a handle: no retries, the handle's request, and `value.devnet` set to the handle.

```ts
declare function devnetTransport(
  handle: TransportHandle,
  config?: { readonly timeout?: number | undefined; readonly traceOnFailure?: boolean | undefined }
): DevnetTransport
```

Re-exported from [`devnet/viem/transport`](viem/transport.md#devnettransport-1).

**Example** (A client on a devnet chain)

```ts
import { devnetTransport, makeTransportHandle } from "devnet/viem"
import { createTestClient, publicActions } from "viem"
import { foundry } from "viem/chains"

const handle = makeTransportHandle({ rpcUrl: "http://127.0.0.1:8545", chain: "l1", chainId: 31337 })
const client = createTestClient({ mode: "anvil", chain: foundry, transport: devnetTransport(handle), cacheTime: 0 })
  .extend(publicActions)

client.transport.devnet.rpcLog.tail(10)
```

### localChain

Since 0.0.1. Stability: unstable.

Returns a template re-keyed for a fresh local chain: its id, name and local URLs, `testnet: true`, and only the
contracts that exist on any chain of the family (the OP predeploys) plus `contracts`.

```ts
declare function localChain<const chain extends Chain, const id extends number>(
  template: chain,
  parameters: {
    readonly id: id
    readonly rpcUrl: string
    readonly wsUrl?: string | undefined
    readonly name?: string | undefined
    readonly sourceId?: number | undefined
    readonly contracts?: {
      [x: string]: ChainContract | { [sourceId: number]: ChainContract | undefined } | undefined
      ensRegistry?: ChainContract | undefined
      ensUniversalResolver?: ChainContract | undefined
      multicall3?: ChainContract | undefined
      erc6492Verifier?: ChainContract | undefined
    } | undefined
  }
): LocalChain<chain, id>
```

Re-exported from [`devnet/viem/chain`](viem/chain.md#localchain).

**Example** (An OP Stack chain on a local node)

```ts
import { localChain } from "devnet/viem"
import { optimism } from "viem/chains"

const chain = localChain(optimism, { id: 901, rpcUrl: "http://127.0.0.1:8545" })
chain.id // => 901
chain.contracts?.l1Block?.address // => "0x4200000000000000000000000000000000000015"
chain.contracts?.portal // => undefined
```

### makeTransportHandle

Since 0.0.1. Stability: unstable.

Creates the handle of a devnet transport for a node at `rpcUrl`.

**Details**

The handle owns the RPC log (200 calls by default) and the ABI registry. `onRequest` runs around every request;
the Effect side uses it for per-call spans.

```ts
declare function makeTransportHandle(
  parameters: {
    readonly rpcUrl: string
    readonly wsUrl?: string | undefined
    readonly chain: string
    readonly chainId: number
    readonly family?: Family | undefined
    readonly engine?: string | undefined
    readonly devnet?: string | undefined
    readonly registry?: AbiRegistry | undefined
    readonly logSize?: number | undefined
    readonly timeout?: number | undefined
    readonly onRequest?: RequestHook | undefined
  }
): TransportHandle
```

Re-exported from [`devnet/viem/transport`](viem/transport.md#maketransporthandle).

### memorySignatureCache

Since 0.0.1. Stability: unstable.

A cache in memory, for one process.

```ts
declare function memorySignatureCache(): SignatureCache
```

Re-exported from [`devnet/viem/signatures`](viem/signatures.md#memorysignaturecache).

### mirrorChain

Since 0.0.1. Stability: unstable.

Returns a real chain re-keyed for a local fork of it: local URLs, `testnet: true`, contracts keyed by the parent
chain re-keyed to `sourceId`, and contracts created after `forkBlock` dropped.

```ts
declare function mirrorChain<const chain extends Chain>(
  real: chain,
  parameters: {
    readonly rpcUrl: string
    readonly wsUrl?: string | undefined
    readonly id?: number | undefined
    readonly sourceId?: number | undefined
    readonly forkBlock?: bigint | undefined
  }
): LocalChain<chain, chain["id"]>
```

Re-exported from [`devnet/viem/chain`](viem/chain.md#mirrorchain).

**Example** (A fork of Base at a block)

```ts
import { mirrorChain } from "devnet/viem"
import { base } from "viem/chains"

const chain = mirrorChain(base, { rpcUrl: "http://127.0.0.1:8546", sourceId: 31337, forkBlock: BigInt(20_000_000) })
chain.id // => 8453
chain.contracts?.multicall3?.address // => "0xca11bde05977b3631167028862be2a173976ca11"
Object.keys(chain.contracts?.portal ?? {}) // => ["31337"]
```

### parseArtifact

Since 0.0.1. Stability: unstable.

Parses a Foundry (`bytecode.object`) or Hardhat (`_format`, `bytecode` string) artifact. With `abi`, the file's ABI
must have the same functions, events, errors and constructor (in any order), and the artifact is typed with it.

```ts
declare function parseArtifact<const abi extends Abi = Abi>(
  json: unknown,
  options?: { readonly abi?: abi | undefined; readonly path?: string | undefined }
): Artifact<abi>
```

Re-exported from [`devnet/viem/artifact`](viem/artifact.md#parseartifact).

### signatureLookup

Since 0.0.1. Stability: unstable.

A lookup against a 4byte-style database (Sourcify's by default): cached selectors are answered from `cache`, the
rest in one GET. Errors share the function selector namespace, so they are looked up as functions.

```ts
declare function signatureLookup(
  options?: {
    readonly endpoint?: string | undefined
    readonly cache?: SignatureCache | undefined
    readonly fetch?: typeof globalThis.fetch | undefined
  }
): SignatureLookup
```

Re-exported from [`devnet/viem/signatures`](viem/signatures.md#signaturelookup).

## Decorators

### devnetActions

Since 0.0.1. Stability: unstable.

Returns the decorator that adds `client.devnet` to any client of an anvil node.

```ts
declare function devnetActions(): <
  transport extends Transport,
  chain extends Chain | undefined,
  account extends Account | undefined
>(client: Client<transport, chain, account>) => DevnetActions
```

Re-exported from [`devnet/viem/decorator`](viem/decorator.md#devnetactions).

### opDevnetActions

Since 0.0.1. Stability: unstable.

Returns the decorator that adds `client.devnet.injectDeposit` to a client of an OP Stack or Base node that already
has `devnetActions()`.

```ts
declare function opDevnetActions(): <
  transport extends Transport,
  chain extends Chain | undefined,
  account extends Account | undefined
>(client: Client<transport, chain, account> & DevnetActions) => OpDevnetActions & DevnetActions
```

Re-exported from [`devnet/viem/decorator`](viem/decorator.md#opdevnetactions).

### tempoDevnetActions

Since 0.0.1. Stability: unstable.

Returns the decorator that adds `client.devnet.tempo` to a client of a Tempo node that already has
`devnetActions()`.

**Details**

viem merges decorators shallowly, so this keeps the existing `client.devnet` members and adds `tempo` to them.

```ts
declare function tempoDevnetActions(): <
  transport extends Transport,
  chain extends Chain | undefined,
  account extends Account | undefined
>(client: Client<transport, chain, account> & DevnetActions) => TempoDevnetActions & DevnetActions
```

Re-exported from [`devnet/viem/decorator`](viem/decorator.md#tempodevnetactions).

## Errors

### ArtifactInvalidError

Since 0.0.1. Stability: unstable.

An artifact that cannot be used: a missing or malformed file, no creation bytecode, or an ABI that no longer matches
the one pinned for it.

```ts
class ArtifactInvalidError extends BaseError {
  override name = "ArtifactInvalidError"
  readonly path: string | undefined
  readonly issue: string

  constructor(
    parameters: { readonly path?: string | undefined; readonly issue: string; readonly cause?: Error | undefined }
  )
}
```

Re-exported from [`devnet/viem/errors`](viem/errors.md#artifactinvaliderror).

### ClientClosedError

Since 0.0.1. Stability: unstable.

A request through the client of a devnet that was stopped. The node's port may already belong to another
process, so the request is never sent.

```ts
class ClientClosedError extends BaseError {
  override name = "ClientClosedError"
  readonly chain: string

  constructor(parameters: { readonly chain: string; readonly method: string })
}
```

Re-exported from [`devnet/viem/errors`](viem/errors.md#clientclosederror).

### DeployError

Since 0.0.1. Stability: unstable.

A deploy that could not happen as asked: the deterministic deployer is not on the chain, a CREATE2 deploy left no
code at its address, or an artifact cannot be etched (immutables its constructor would set, no runtime code).

```ts
class DeployError extends BaseError {
  override name = "DeployError"
  readonly kind: "DeployerMissing" | "NoCode" | "Immutables" | "NoRuntimeCode"
  readonly address: Address | undefined

  constructor(parameters: {
    readonly kind: "DeployerMissing" | "NoCode" | "Immutables" | "NoRuntimeCode"
    readonly message: string
    readonly address?: Address | undefined
    readonly hint?: string | undefined
  })
}
```

Re-exported from [`devnet/viem/errors`](viem/errors.md#deployerror).

### DevnetActionError

Since 0.0.1. Stability: unstable.

A devnet action that could not do what was asked: a transaction that was never mined, an impersonation that
failed, or invalid parameters.

```ts
class DevnetActionError extends BaseError {
  override name = "DevnetActionError"
  readonly kind: "NotMined" | "Impersonation" | "InvalidParameters"

  constructor(parameters: {
    readonly kind: "NotMined" | "Impersonation" | "InvalidParameters"
    readonly message: string
    readonly hint?: string | undefined
    readonly cause?: Error | undefined
  })
}
```

Re-exported from [`devnet/viem/errors`](viem/errors.md#devnetactionerror).

### FundingFailedError

Since 0.0.1. Stability: unstable.

`fundErc20` could not set the balance with any strategy.

```ts
class FundingFailedError extends BaseError {
  override name = "FundingFailedError"
  readonly token: Address
  readonly holder: Address
  readonly tried: ReadonlyArray<string>

  constructor(
    parameters: { readonly token: Address; readonly holder: Address; readonly tried: ReadonlyArray<string> }
  )
}
```

Re-exported from [`devnet/viem/errors`](viem/errors.md#fundingfailederror).

### InvalidInteropMessageError

Since 0.0.1. Stability: unstable.

An interop message the relayer's strict validation refused before it was sent: its identifier names a chain outside
the dependency set, or no log on the source chain matches it.

```ts
class InvalidInteropMessageError extends BaseError {
  override name = "InvalidInteropMessageError"
  readonly check:
    | "unknown-source-chain"
    | "not-in-dependency-set"
    | "log-missing"
    | "timestamp-mismatch"
    | "payload-mismatch"
  readonly messageHash: Hex

  constructor(parameters: {
    readonly check: InvalidInteropMessageError["check"]
    readonly messageHash: Hex
    readonly detail: string
  })
}
```

Re-exported from [`devnet/viem/errors`](viem/errors.md#invalidinteropmessageerror).

### MultipleTransactionsInBlockError

Since 0.0.1. Stability: unstable.

A block-level reading of a transaction's effect is not possible: other transactions share its block.

```ts
class MultipleTransactionsInBlockError extends BaseError {
  override name = "MultipleTransactionsInBlockError"
  readonly blockNumber: bigint
  readonly count: number

  constructor(parameters: { readonly blockNumber: bigint; readonly count: number })
}
```

Re-exported from [`devnet/viem/errors`](viem/errors.md#multipletransactionsinblockerror).

### TraceUnavailableError

Since 0.0.1. Stability: unstable.

The node cannot trace: it lacks the `debug_` method or the tracer asked for.

```ts
class TraceUnavailableError extends BaseError {
  override name = "TraceUnavailableError"
  readonly method: string

  constructor(parameters: { readonly method: string; readonly cause?: Error | undefined })
}
```

Re-exported from [`devnet/viem/errors`](viem/errors.md#traceunavailableerror).

### TransactionRevertedError

Since 0.0.1. Stability: unstable.

A transaction sent by `send` was mined and reverted. `frame` is the deepest failing call, decoded; it is
`undefined` when the transaction could not be traced, and the revert is still reported.

```ts
class TransactionRevertedError extends BaseError {
  override name = "TransactionRevertedError"
  readonly receipt: TransactionReceipt
  readonly frame: RevertFrame | undefined

  constructor(parameters: {
    readonly receipt: TransactionReceipt
    readonly frame: RevertFrame | undefined
    readonly cause?: Error | undefined
  })
}
```

Re-exported from [`devnet/viem/errors`](viem/errors.md#transactionrevertederror).

### UnlinkedBytecodeError

Since 0.0.1. Stability: unstable.

Bytecode that still has library placeholders: the libraries it needs were not given, or a bare library name
matched several.

```ts
class UnlinkedBytecodeError extends BaseError {
  override name = "UnlinkedBytecodeError"
  readonly missing: ReadonlyArray<string>
  readonly ambiguous: ReadonlyArray<string>

  constructor(
    parameters: { readonly missing: ReadonlyArray<string>; readonly ambiguous?: ReadonlyArray<string> | undefined }
  )
}
```

Re-exported from [`devnet/viem/errors`](viem/errors.md#unlinkedbytecodeerror).

## Getters

### getAbiRegistry

Since 0.0.1. Stability: unstable.

Returns the registry of a client: its devnet transport's registry, or one kept per transport for other clients.

```ts
declare function getAbiRegistry(client: Client): AbiRegistry
```

Re-exported from [`devnet/viem/registry`](viem/registry.md#getabiregistry).

## Guards

### isDevnetTransport

Since 0.0.1. Stability: unstable.

Checks whether a client sends through a devnet transport.

```ts
declare function isDevnetTransport(client: Client): boolean
```

Re-exported from [`devnet/viem/transport`](viem/transport.md#isdevnettransport).

## Models

### AbiEntry

Since 0.0.1. Stability: unstable.

A known contract.

```ts
interface AbiEntry {
  readonly address: Address
  readonly abi: Abi | undefined
  readonly label: string | undefined
}
```

Re-exported from [`devnet/viem/registry`](viem/registry.md#abientry).

### AbiError

Since 0.0.1. Stability: unstable.

An error fragment of an ABI.

```ts
type AbiError = Extract<Abi[number], { readonly type: "error" }>
```

Re-exported from [`devnet/viem/registry`](viem/registry.md#abierror).

### AbiRegistry

Since 0.0.1. Stability: unstable.

Contracts known by address, case-insensitively.

```ts
interface AbiRegistry {
  readonly register: (
    entry: { readonly address: Address; readonly abi: Abi; readonly label?: string | undefined }
  ) => void
  readonly label: (entry: { readonly address: Address; readonly label: string }) => void
  readonly lookup: (address: Address) => AbiEntry | undefined
  readonly errors: () => ReadonlyArray<AbiError>
  readonly entries: () => ReadonlyArray<AbiEntry>
}
```

Re-exported from [`devnet/viem/registry`](viem/registry.md#abiregistry).

**Members**

- `errors`: Every error fragment of every registered ABI, once per selector.

### ActionsFor

Since 0.0.1. Stability: unstable.

The actions of a devnet client of family `F`: anvil's test actions, public and wallet actions, `client.devnet`,
and the family's viem actions.

```ts
type ActionsFor<
  F extends Family,
  L1 extends boolean,
  chain extends Chain,
  account extends Account | undefined = undefined
> =
  & { readonly mode: "anvil" }
  & TestActions
  & PublicActions<DevnetTransport, chain, account>
  & WalletActions<chain, account>
  & DevnetActions
  & (F extends "opStack" | "base" ? PublicActionsL2<chain, account> & WalletActionsL2<chain, account> & OpDevnetActions
    : unknown)
  & (L1 extends true ? PublicActionsL1<chain, account> & WalletActionsL1<chain, account> : unknown)
  & (F extends "tempo" ? TempoActions<chain, account> & TempoDevnetActions : unknown)
```

Re-exported from [`devnet/viem/client`](viem/client.md#actionsfor).

### AnvilMetadata

Since 0.0.1. Stability: unstable.

The node's identity, from `anvil_metadata`.

```ts
interface AnvilMetadata {
  readonly clientVersion: string
  readonly clientSemver: string
  readonly clientCommitSha: string
  readonly chainId: number
  readonly instanceId: Hash
  readonly latestBlockNumber: bigint
  readonly latestBlockHash: Hash
  readonly forkedNetwork: {
    readonly chainId: number
    readonly forkBlockNumber: bigint
    readonly forkBlockHash: Hash
  } | null
  readonly snapshots: Readonly<Record<string, readonly [bigint, Hash]>>
}
```

Re-exported from [`devnet/viem/actions/introspection`](viem/actions/introspection.md#anvilmetadata).

**Members**

- `clientVersion`: Such as `"anvil/v1.10.1"`.
- `instanceId`: Changes on every restart and every `anvil_reset`, so it tells two runs of one port apart.
- `snapshots`: The snapshots taken, by id: the block number and hash each reverts to.

### AnvilNodeInfo

Since 0.0.1. Stability: unstable.

The node's configuration and head, from `anvil_nodeInfo`.

```ts
interface AnvilNodeInfo {
  readonly currentBlockNumber: bigint
  readonly currentBlockTimestamp: bigint
  readonly currentBlockHash: Hash
  readonly hardFork: string
  readonly transactionOrder: string
  readonly environment: {
    readonly baseFee: bigint
    readonly chainId: number
    readonly gasLimit: bigint
    readonly gasPrice: bigint
  }
  readonly forkConfig: {
    readonly forkUrl: string | null
    readonly forkBlockNumber: bigint | null
    readonly forkRetryBackoff: number | null
  }
  readonly network: string
}
```

Re-exported from [`devnet/viem/actions/introspection`](viem/actions/introspection.md#anvilnodeinfo).

**Members**

- `hardFork`: The active hardfork, as anvil names it (`"Bpo1"`, `"T13"`, …).
- `network`: `"ethereum"`, `"optimism"`, `"tempo"`, …

### AnvilRpcSchema

Since 0.0.1. Stability: unstable.

The anvil methods devnet's actions send, beyond viem's `TestRpcSchema<"anvil">`.

```ts
type AnvilRpcSchema = [
  Entry<"anvil_addBalance", [address: Address, value: Quantity], null>,
  Entry<"anvil_dealERC20", [holder: Address, token: Address, amount: Quantity], null>,
  Entry<"anvil_setERC20Allowance", [owner: Address, spender: Address, token: Address, amount: Quantity], null>,
  Entry<"anvil_autoImpersonateAccount", [enabled: boolean], null>,
  Entry<"anvil_impersonateSignature", [[signature: Hex, address: Address]], null>,
  Entry<"anvil_mine_detailed", [{ blocks?: number; timestamp?: number }], Array<RpcBlock>>,
  Entry<"anvil_getIntervalMining", [], number | null>,
  Entry<"anvil_setMiningPaused", [paused: boolean], null>,
  Entry<"anvil_getMiningPaused", [], boolean>,
  Entry<"anvil_setTime", [timestamp: number], number>,
  Entry<"anvil_getGenesisTime", [], number>,
  Entry<"anvil_getLastBlockWallTime", [], number>,
  Entry<"anvil_setNextBlockPrevRandao", [value: Hash], null>,
  Entry<"anvil_setNextBlockParentBeaconBlockRoot", [root: Hash], null>,
  Entry<"anvil_setChainId", [id: number], null>,
  Entry<"anvil_dropAllTransactions", [], null>,
  Entry<"anvil_removePoolTransactions", [sender: Address], null>,
  Entry<"txpool_contentFrom", [address: Address], {
    pending: Record<string, RpcTransaction>
    queued: Record<string, RpcTransaction>
  }>,
  Entry<"debug_clearTxpool", [], null>,
  Entry<"anvil_reorg", [depth: number, transactions: Array<[Hex | RpcTransactionRequest, number]>], null>,
  Entry<"anvil_rollback", [depth?: number], null>,
  Entry<"anvil_nodeInfo", [], Record<string, unknown>>,
  Entry<"anvil_metadata", [], Record<string, unknown>>,
  Entry<"anvil_getBlobByHash", [hash: Hash], Hex | null>,
  Entry<"anvil_getBlobsByTransactionHash", [hash: Hash], Array<Hex> | null>,
  Entry<"eth_sendTransactionSync", [transaction: RpcTransactionRequest], RpcTransactionReceipt>,
  Entry<"eth_sendRawTransactionConditional", [transaction: Hex, conditions: Record<string, unknown>], Hash>,
  Entry<"eth_resend", [transaction: RpcTransactionRequest, gasPrice?: Quantity, gas?: Quantity], Hash>,
  Entry<
    "eth_callMany",
    [
      bundles: Array<{ transactions: Array<RpcTransactionRequest> }>,
      context?: { blockNumber?: BlockId; transactionIndex?: number },
      stateOverride?: RpcStateOverride
    ],
    Array<Array<{ value?: Hex; error?: string }>>
  >,
  Entry<"eth_callBundle", [bundle: { txs: Array<Hex>; blockNumber: Quantity; stateBlockNumber: BlockId }], unknown>,
  Entry<"debug_traceTransaction", [hash: Hash, options?: { tracer?: string; tracerConfig?: unknown }], unknown>,
  Entry<
    "debug_traceCall",
    [transaction: RpcTransactionRequest, block?: BlockId, options?: { tracer?: string; tracerConfig?: unknown }],
    unknown
  >
]
```

Re-exported from [`devnet/viem/schema`](viem/schema.md#anvilrpcschema).

### Artifact

Since 0.0.1. Stability: unstable.

A compiled contract: its ABI, creation code (which may hold library placeholders) and, when the artifact has them,
runtime code, link and immutable references and names.

```ts
interface Artifact<abi extends Abi = Abi> {
  readonly abi: abi
  readonly bytecode: Hex
  readonly deployedBytecode?: Hex | undefined
  readonly linkReferences?: LinkReferences | undefined
  readonly deployedLinkReferences?: LinkReferences | undefined
  readonly immutableReferences?: ImmutableReferences | undefined
  readonly contractName?: string | undefined
  readonly sourceName?: string | undefined
}
```

Re-exported from [`devnet/viem/artifact`](viem/artifact.md#artifact).

### CallBundleResult

Since 0.0.1. Stability: unstable.

The outcome of `callBundle`.

```ts
interface CallBundleResult {
  readonly bundleHash: Hash
  readonly bundleGasPrice: bigint
  readonly coinbaseDiff: bigint
  readonly ethSentToCoinbase: bigint
  readonly gasFees: bigint
  readonly totalGasUsed: bigint
  readonly stateBlockNumber: bigint
  readonly results: ReadonlyArray<CallBundleTransactionResult>
}
```

Re-exported from [`devnet/viem/actions/simulation`](viem/actions/simulation.md#callbundleresult).

### CallBundleTransactionResult

Since 0.0.1. Stability: unstable.

The outcome of one transaction of `callBundle`.

```ts
interface CallBundleTransactionResult {
  readonly txHash: Hash
  readonly fromAddress: Address
  readonly toAddress: Address | null
  readonly gasUsed: bigint
  readonly gasPrice: bigint
  readonly gasFees: bigint
  readonly coinbaseDiff: bigint
  readonly ethSentToCoinbase: bigint
  readonly value?: Hex | undefined
  readonly revert?: string | undefined
  readonly error?: string | undefined
}
```

Re-exported from [`devnet/viem/actions/simulation`](viem/actions/simulation.md#callbundletransactionresult).

### CallManyResult

Since 0.0.1. Stability: unstable.

The outcome of one call of `callMany`: its return data, or the reason it failed.

```ts
interface CallManyResult {
  readonly value?: Hex | undefined
  readonly error?: string | undefined
}
```

Re-exported from [`devnet/viem/actions/simulation`](viem/actions/simulation.md#callmanyresult).

### CallTrace

Since 0.0.1. Stability: unstable.

One call frame of a `callTracer` trace, with its sub-calls and, when its contract's ABI is known, what it called,
returned, reverted with and emitted.

```ts
interface CallTrace {
  readonly type: string
  readonly from: Address
  readonly to?: Address | undefined
  readonly value?: bigint | undefined
  readonly gas: bigint
  readonly gasUsed: bigint
  readonly input: Hex
  readonly output?: Hex | undefined
  readonly error?: string | undefined
  readonly revertReason?: string | undefined
  readonly calls?: ReadonlyArray<CallTrace> | undefined
  readonly logs?: ReadonlyArray<{
    readonly address: Address
    readonly topics: ReadonlyArray<Hex>
    readonly data: Hex
    readonly decoded?: { readonly eventName: string; readonly args: unknown } | undefined
  }>
  readonly label?: string | undefined
  readonly call?: {
    readonly functionName: string
    readonly args: ReadonlyArray<unknown>
    readonly result?: unknown
  } | undefined
  readonly revert?: DecodedRevert | undefined
}
```

Re-exported from [`devnet/viem/actions/tracing`](viem/actions/tracing.md#calltrace).

**Members**

- `type`: `"CALL"`, `"STATICCALL"`, `"DELEGATECALL"`, `"CREATE"`, …
- `label`: The label of `to` in the ABI registry.
- `call`: The function called, its arguments and (on success) its result, when `to`'s ABI is known.
- `revert`: The revert, decoded, when the frame failed with revert data.

### CallTracerConfig

Since 0.0.1. Stability: unstable.

Options of the `callTracer`.

```ts
interface CallTracerConfig {
  readonly onlyTopCall?: boolean | undefined
  readonly withLog?: boolean | undefined
}
```

Re-exported from [`devnet/viem/actions/tracing`](viem/actions/tracing.md#calltracerconfig).

### ClientFor

Since 0.0.1. Stability: unstable.

The client type of a chain of family `F`; `L1` adds the OP Stack L1 actions to a chain that OP chains settle on.

**Details**

It is the client viem itself infers for `createTestClient(…).extend(…)`, with the actions as its extension, so
`client.extend(…)` keeps every action.

```ts
type ClientFor<
  F extends Family,
  L1 extends boolean,
  chain extends Chain,
  account extends Account | undefined = undefined
> = Client<
  DevnetTransport,
  chain,
  account,
  [...TestRpcSchema<"anvil">, ...DevnetRpcSchema],
  ActionsFor<F, L1, chain, account>
>
```

Re-exported from [`devnet/viem/client`](viem/client.md#clientfor).

### DecodedLog

Since 0.0.1. Stability: unstable.

A log decoded with the ABI registered at its address (then the ABIs passed), with that address's label.

```ts
type DecodedLog = Log & {
  readonly eventName?: string | undefined
  readonly args?: unknown
  readonly label?: string | undefined
}
```

Re-exported from [`devnet/viem/decode`](viem/decode.md#decodedlog).

### DecodedRevert

Since 0.0.1. Stability: unstable.

A decoded revert: a custom error (and where its ABI came from), `Error(string)`'s reason, a panic, data nothing
decodes, or no data at all.

```ts
type DecodedRevert =
  | {
    readonly kind: "custom"
    readonly errorName: string
    readonly args: ReadonlyArray<unknown>
    readonly selector: Hex
    readonly signature: string
    readonly contract?: string | undefined
    readonly source: "registry" | "abis" | "well-known" | "lookup"
  }
  | { readonly kind: "reason"; readonly reason: string }
  | { readonly kind: "panic"; readonly code: bigint; readonly description: string }
  | { readonly kind: "unknown"; readonly data: Hex }
  | { readonly kind: "empty" }
```

Re-exported from [`devnet/viem/decode`](viem/decode.md#decodedrevert).

**Members**

- `contract`: The label of the contract whose ABI declares the error, when the registry has it.

### DeployArtifactParameters

Since 0.0.1. Stability: unstable.

The parameters of `deployArtifact`.

```ts
type DeployArtifactParameters<abi extends Abi> =
  & {
    readonly artifact: Artifact<abi>
    readonly libraries?: Libraries | undefined
    readonly salt?: Hex | undefined
    readonly label?: string | undefined
    readonly account?: Account | Address | undefined
    readonly value?: bigint | undefined
    readonly gas?: bigint | undefined
  }
  & ArgsOf<abi>
```

Re-exported from [`devnet/viem/actions/deploy`](viem/actions/deploy.md#deployartifactparameters).

**Members**

- `salt`: Deploy through the deterministic deployer with this salt (see `deterministicDeploy`).
- `label`: The name traces and reverts use; the artifact's contract name by default.

### DeployArtifactReturnType

Since 0.0.1. Stability: unstable.

A deployed contract: its address, the transaction (none when a CREATE2 deploy found it already there) and a viem
contract instance on the client.

```ts
interface DeployArtifactReturnType<abi extends Abi, client extends Client> {
  readonly address: Address
  readonly abi: abi
  readonly hash: Hash | undefined
  readonly receipt: TransactionReceipt | undefined
  readonly contract: GetContractReturnType<abi, client>
}
```

Re-exported from [`devnet/viem/actions/deploy`](viem/actions/deploy.md#deployartifactreturntype).

**Members**

- `abi`: The artifact's ABI, so the result can stand for the contract in assertions.

### DevnetActions

Since 0.0.1. Stability: unstable.

The actions under `client.devnet`.

```ts
type DevnetActions = {
  readonly devnet: DevnetNamespace
}
```

Re-exported from [`devnet/viem/decorator`](viem/decorator.md#devnetactions-1).

### DevnetClient

Since 0.0.1. Stability: unstable.

The client of any devnet chain.

```ts
type DevnetClient = ClientFor<Family, boolean, Chain, Account | undefined>
```

Re-exported from [`devnet/viem/client`](viem/client.md#devnetclient).

### DevnetNamespace

Since 0.0.1. Stability: unstable.

The members of `client.devnet`: every standalone action of `devnet/viem`, bound to the client.

```ts
type DevnetNamespace =
  & { readonly [Name in Exclude<keyof typeof actions, GenericAction>]: Bound<(typeof actions)[Name]> }
  & {
    readonly deployArtifact: <const abi extends Abi>(
      parameters: DeployArtifactParameters<abi>
    ) => Promise<DeployArtifactReturnType<abi, Client>>
    readonly deterministicDeploy: <const abi extends Abi>(
      parameters: Parameters<typeof deterministicDeploy<abi>>[1]
    ) => ReturnType<typeof deterministicDeploy<abi>>
    readonly simulateAt: <const calls extends ReadonlyArray<unknown>>(
      options: SimulateAtOptions<calls>
    ) => Promise<SimulateAtResult<calls>>
  }
```

Re-exported from [`devnet/viem/decorator`](viem/decorator.md#devnetnamespace).

### DevnetRpcSchema

Since 0.0.1. Stability: unstable.

Every method devnet types on top of viem's `TestRpcSchema<"anvil">`.

```ts
type DevnetRpcSchema = [...AnvilRpcSchema, ...TempoRpcSchema, ...RawRpcSchema]
```

Re-exported from [`devnet/viem/schema`](viem/schema.md#devnetrpcschema).

**Example** (A raw Otterscan request)

```ts
const creator = await client.request({ method: "ots_getContractCreator", params: [address] })
```

### DevnetTransport

Since 0.0.1. Stability: unstable.

A viem transport whose `value.devnet` is the chain's handle.

```ts
type DevnetTransport = Transport<"devnet", { readonly devnet: TransportHandle }>
```

Re-exported from [`devnet/viem/transport`](viem/transport.md#devnettransport).

### DevnetWallet

Since 0.0.1. Stability: unstable.

A devnet wallet: its EIP-1193 provider, a viem transport and wallet client over it, and the methods it was asked.

```ts
interface DevnetWallet {
  readonly account: LocalAccount
  readonly provider: EIP1193Provider
  readonly transport: CustomTransport
  readonly client: WalletClient<CustomTransport, Chain, JsonRpcAccount>
  readonly requests: ReadonlyArray<string>
}
```

Re-exported from [`devnet/viem/wallet`](viem/wallet.md#devnetwallet).

**Members**

- `account`: The account the wallet signs with.
- `transport`: `custom(provider)`: pass it to `createWalletClient`, wagmi's connectors or your app's own client.
- `client`: A wallet client over `transport` whose account is the address only, so viem sends every request through the
  wallet instead of signing locally.
- `requests`: The method of every request the wallet received, oldest first. The array is live: a reference taken before a
  send (`const { requests } = wallet`) shows the requests made after it.

### DevnetWalletOptions

Since 0.0.1. Stability: unstable.

The options of `createDevnetWallet`.

```ts
interface DevnetWalletOptions {
  readonly atomic?: boolean | undefined
  readonly paymaster?: boolean | undefined
  readonly chainId?: number | undefined
  readonly rejectAfter?: number | undefined
}
```

Re-exported from [`devnet/viem/wallet`](viem/wallet.md#devnetwalletoptions).

**Members**

- `atomic`: Whether bundles are atomic: all their calls or none. `wallet_getCapabilities` reports `atomic` as `"supported"`
  or `"unsupported"`, and `atomicRequired` bundles fail with 5760 without it. `false` by default.
- `paymaster`: Whether `wallet_getCapabilities` reports ERC-7677's `paymasterService` and `wallet_sendCalls` accepts it. The
  account still pays the gas. `false` by default.
- `chainId`: The chain id the wallet reports; the chain's own by default. It refuses to switch to any other.
- `rejectAfter`: Approves this many sends (`eth_sendTransaction` or `wallet_sendCalls` requests), then rejects every later one
  with 4001, as a user who stops approving would. Unlimited by default.

### Erc20BalanceLocation

Since 0.0.1. Stability: unstable.

Where a holder's balance is: the storage `slot` of the contract at `address` (the token, or a proxy's storage),
its layout, and `bits` when the balance shares its word with other data (the low `bits` bits hold it).

```ts
interface Erc20BalanceLocation {
  readonly address: Address
  readonly slot: Hex
  readonly layout: Erc20BalanceSlot
  readonly bits: number | undefined
}
```

Re-exported from [`devnet/viem/actions/findErc20BalanceSlot`](viem/actions/findErc20BalanceSlot.md#erc20balancelocation).

### Erc20BalanceSlot

Since 0.0.1. Stability: unstable.

How a token lays out balances: a mapping at `slot` (Solidity hashes `holder ‖ slot`, Vyper `slot ‖ holder`), or
a slot found for one holder only, such as Solady's seeded layout.

```ts
type Erc20BalanceSlot =
  | { readonly kind: "mapping"; readonly slot: bigint; readonly order: "key-slot" | "slot-key" }
  | { readonly kind: "raw"; readonly slot: Hex }
```

Re-exported from [`devnet/viem/actions/findErc20BalanceSlot`](viem/actions/findErc20BalanceSlot.md#erc20balanceslot).

### Family

Since 0.0.1. Stability: unstable.

The chain families of devnet, as `devnet/effect`'s `Family` names them.

```ts
type Family = "ethereum" | "opStack" | "base" | "tempo" | "monad" | "celo" | "custom"
```

Re-exported from [`devnet/viem/transport`](viem/transport.md#family).

### FundingStrategy

Since 0.0.1. Stability: unstable.

How `fundErc20` set the balance.

```ts
type FundingStrategy = "cached" | "anvil_dealERC20" | "slot" | "mint"
```

Re-exported from [`devnet/viem/actions/fundErc20`](viem/actions/fundErc20.md#fundingstrategy).

### ImmutableReferences

Since 0.0.1. Stability: unstable.

Byte ranges of immutables in runtime code, by AST id.

```ts
type ImmutableReferences = Readonly<
  Record<string, ReadonlyArray<{ readonly start: number; readonly length: number }>>
>
```

Re-exported from [`devnet/viem/artifact`](viem/artifact.md#immutablereferences).

### ImpersonatedAccount

Since 0.0.1. Stability: unstable.

An impersonated address, usable as `account`. Disposing it (`await using`) stops the impersonation once no other
impersonation of the same address is active.

```ts
type ImpersonatedAccount = JsonRpcAccount & AsyncDisposable & { readonly stop: () => Promise<void> }
```

Re-exported from [`devnet/viem/actions/impersonation`](viem/actions/impersonation.md#impersonatedaccount).

### Libraries

Since 0.0.1. Stability: unstable.

Library addresses by `"File.sol:Library"`, or by bare `"Library"` when only one library has that name.

```ts
type Libraries = Readonly<Record<string, Address>>
```

Re-exported from [`devnet/viem/artifact`](viem/artifact.md#libraries).

### LinkReferences

Since 0.0.1. Stability: unstable.

Byte ranges of library placeholders in bytecode, by source file and library name.

```ts
type LinkReferences = Readonly<
  Record<string, Readonly<Record<string, ReadonlyArray<{ readonly start: number; readonly length: number }>>>>
>
```

Re-exported from [`devnet/viem/artifact`](viem/artifact.md#linkreferences).

### LocalChain

Since 0.0.1. Stability: unstable.

A chain template re-keyed for a local node.

```ts
type LocalChain<chain extends Chain, id extends number = number> =
  & Omit<chain, "id" | "name" | "rpcUrls" | "testnet" | "sourceId" | "contracts">
  & {
    readonly id: id
    readonly name: string
    readonly rpcUrls: {
      readonly default: { readonly http: readonly [string]; readonly webSocket?: readonly [string] | undefined }
    }
    readonly testnet: true
    readonly sourceId?: number | undefined
    readonly contracts?: Contracts | undefined
  }
```

Re-exported from [`devnet/viem/chain`](viem/chain.md#localchain-1).

### NodeSignedTransactionRequest

Since 0.0.1. Stability: unstable.

A transaction for the node to sign: `from` must be impersonated or one of the node's unlocked accounts.

```ts
type NodeSignedTransactionRequest = TransactionRequest & { readonly from: Address }
```

Re-exported from [`devnet/viem/actions/sends`](viem/actions/sends.md#nodesignedtransactionrequest).

### OpDevnetActions

Since 0.0.1. Stability: unstable.

The OP Stack actions under `client.devnet` (OP Stack and Base chains).

```ts
type OpDevnetActions = {
  readonly devnet: { readonly injectDeposit: Bound<typeof injectDeposit> }
}
```

Re-exported from [`devnet/viem/decorator`](viem/decorator.md#opdevnetactions-1).

### RawRpcSchema

Since 0.0.1. Stability: unstable.

The namespaces devnet has no action for, typed loosely.

```ts
type RawRpcSchema = [
  Entry<"trace_block", Loose, unknown>,
  Entry<"trace_blockOpcodeGas", Loose, unknown>,
  Entry<"trace_call", Loose, unknown>,
  Entry<"trace_callMany", Loose, unknown>,
  Entry<"trace_filter", Loose, unknown>,
  Entry<"trace_get", Loose, unknown>,
  Entry<"trace_rawTransaction", Loose, unknown>,
  Entry<"trace_replayBlockTransactions", Loose, unknown>,
  Entry<"trace_replayTransaction", Loose, unknown>,
  Entry<"trace_transaction", Loose, unknown>,
  Entry<"trace_transactionOpcodeGas", Loose, unknown>,
  Entry<"ots_getApiLevel", [], number>,
  Entry<"ots_getBlockDetails", Loose, unknown>,
  Entry<"ots_getBlockDetailsByHash", Loose, unknown>,
  Entry<"ots_getBlockTransactions", Loose, unknown>,
  Entry<"ots_getContractCreator", [address: Address], { hash: Hash; creator: Address } | null>,
  Entry<"ots_getInternalOperations", Loose, unknown>,
  Entry<"ots_getTransactionBySenderAndNonce", [sender: Address, nonce: number], Hash | null>,
  Entry<"ots_getTransactionError", [hash: Hash], Hex>,
  Entry<"ots_hasCode", [address: Address, block: BlockId], boolean>,
  Entry<"ots_searchTransactionsAfter", Loose, unknown>,
  Entry<"ots_searchTransactionsBefore", Loose, unknown>,
  Entry<"ots_traceTransaction", Loose, unknown>,
  Entry<"erigon_getHeaderByNumber", Loose, unknown>,
  Entry<"debug_getRawHeader", [block: BlockId], Hex>,
  Entry<"debug_getRawBlock", [block: BlockId], Hex>,
  Entry<"debug_getRawTransaction", [hash: Hash], Hex | null>,
  Entry<"debug_getRawReceipts", [block: BlockId], Array<Hex>>,
  Entry<"debug_getRawTransactions", [block: BlockId], Array<Hex>>,
  Entry<"debug_codeByHash", Loose, unknown>,
  Entry<"debug_accountInfoAt", Loose, unknown>,
  Entry<"debug_executionWitness", Loose, unknown>,
  Entry<"eth_getBlockAccessList", Loose, unknown>,
  Entry<"eth_getBlockAccessListByBlockHash", Loose, unknown>,
  Entry<"eth_getBlockAccessListByBlockNumber", Loose, unknown>,
  Entry<"eth_getBlockAccessListRaw", Loose, unknown>
]
```

Re-exported from [`devnet/viem/schema`](viem/schema.md#rawrpcschema).

### RequestHook

Since 0.0.1. Stability: unstable.

Runs around every request of a transport, for tracing; it must call `next` once.

```ts
type RequestHook = (
  call: { readonly method: string; readonly params?: unknown },
  next: () => Promise<unknown>
) => Promise<unknown>
```

Re-exported from [`devnet/viem/transport`](viem/transport.md#requesthook).

### RevertFrame

Since 0.0.1. Stability: unstable.

The deepest call frame of a reverted transaction, decoded with the ABI registry.

```ts
interface RevertFrame {
  readonly to: Address
  readonly label: string | undefined
  readonly functionName: string | undefined
  readonly errorName: string | undefined
  readonly args: ReadonlyArray<unknown> | undefined
  readonly reason: string | undefined
  readonly data: Hex | undefined
  readonly depth: number
}
```

Re-exported from [`devnet/viem/errors`](viem/errors.md#revertframe).

**Members**

- `to`: The contract that reverted.
- `label`: Its label in the ABI registry.
- `functionName`: The function called on it, when its ABI is registered.
- `errorName`: The custom error, `"Error"` or `"Panic"`, when the revert data decodes.
- `reason`: The message of `Error(string)`, or what a panic code means.
- `data`: The raw revert data.
- `depth`: How many calls deep the frame is; the transaction's own call is 0.

### RpcEntry

Since 0.0.1. Stability: unstable.

One JSON-RPC call: its method, redacted parameters, timing and outcome.

```ts
interface RpcEntry {
  readonly id: number
  readonly method: string
  readonly params: string
  readonly startedAt: number
  readonly durationMs: number
  readonly outcome: "pending" | "ok" | "error" | "aborted"
  readonly error?: { readonly code?: number | undefined; readonly message: string } | undefined
}
```

Re-exported from [`devnet/viem/rpcLog`](viem/rpcLog.md#rpcentry).

**Members**

- `params`: As JSON, redacted (URLs reduced to their host) and cut to 2 KB.
- `startedAt`: `performance.now()` when the call started: monotonic, never the wall clock.

### RpcLog

Since 0.0.1. Stability: unstable.

A fixed-size log of the last calls, oldest first.

```ts
interface RpcLog {
  readonly entries: () => ReadonlyArray<RpcEntry>
  readonly tail: (count: number) => ReadonlyArray<RpcEntry>
  readonly clear: () => void
  readonly start: (method: string, params: unknown) => (
    outcome: "ok" | "error" | "aborted",
    error?: { readonly code?: number | undefined; readonly message: string } | undefined
  ) => void
}
```

Re-exported from [`devnet/viem/rpcLog`](viem/rpcLog.md#rpclog).

**Members**

- `start`: Records the start of a call and returns the function that records its end.

### SafeProposal

Since 0.0.1. Stability: unstable.

A Safe transaction the wallet proposed: what it runs, at which Safe nonce, who confirmed it, and how it ended.

```ts
interface SafeProposal {
  readonly safeTxHash: Hex
  readonly nonce: bigint
  readonly to: Address
  readonly value: bigint
  readonly data: Hex
  readonly operation: 0 | 1
  readonly safeTxGas: bigint
  readonly confirmations: ReadonlyArray<Address>
  readonly status: "pending" | "success" | "failure"
  readonly transactionHash: Hex | undefined
}
```

Re-exported from [`devnet/viem/safeWallet`](viem/safeWallet.md#safeproposal).

**Members**

- `safeTxHash`: The EIP-712 hash the owners sign, and the id the wallet answers with.
- `operation`: `0` calls `to`; `1` delegates to it, as a bundle does to MultiSendCallOnly.
- `confirmations`: The owners who signed it, in the order they did.
- `status`: `"failure"` when the execution was mined but its call failed (`ExecutionFailure`).
- `transactionHash`: The `execTransaction` transaction, once executed.

### SafeWallet

Since 0.0.1. Stability: unstable.

A Safe wallet: the Safe, its EIP-1193 provider, a viem transport and wallet client over it, the proposals waiting
for execution, and the owners' side of the multisig (`propose`, `confirm`, `execute`).

```ts
interface SafeWallet {
  readonly address: Address
  readonly version: SafeWalletVersion
  readonly owners: ReadonlyArray<LocalAccount>
  readonly provider: EIP1193Provider
  readonly transport: CustomTransport
  readonly client: WalletClient<CustomTransport, Chain, JsonRpcAccount>
  readonly requests: ReadonlyArray<string>
  readonly pending: ReadonlyArray<SafeProposal>
  readonly propose: (transaction: {
    readonly to: Address
    readonly value?: bigint | undefined
    readonly data?: Hex | undefined
    readonly operation?: 0 | 1 | undefined
  }) => Promise<SafeProposal>
  readonly confirm: (safeTxHash: Hex, owner: Address) => Promise<SafeProposal>
  readonly execute: (safeTxHash: Hex) => Promise<SafeProposal>
}
```

Re-exported from [`devnet/viem/safeWallet`](viem/safeWallet.md#safewallet).

**Members**

- `address`: The Safe's address: the account the wallet reports.
- `transport`: `custom(provider)`: pass it to `createWalletClient`, wagmi's connectors or your app's own client.
- `client`: A wallet client over `transport` whose account is the Safe's address.
- `requests`: The method of every request the wallet received, oldest first.
- `pending`: The proposals not executed yet, oldest first.
- `propose`: Proposes a Safe transaction at the next free nonce, confirmed by the first owner; with `autoExecute`, executes it
  when that is enough.
- `confirm`: Adds `owner`'s signature to a proposal; with `autoExecute`, executes it once it has enough.
- `execute`: Executes a proposal with its confirmations through `execTransaction`, sent by the executor.

### SafeWalletOptions

Since 0.0.1. Stability: unstable.

The options of `createSafeWallet`.

```ts
interface SafeWalletOptions {
  readonly owners: ReadonlyArray<LocalAccount>
  readonly threshold?: number | undefined
  readonly version?: SafeWalletVersion | undefined
  readonly l2?: boolean | undefined
  readonly saltNonce?: bigint | undefined
  readonly address?: Address | undefined
  readonly autoExecute?: boolean | undefined
  readonly safeTxGas?: bigint | undefined
  readonly executor?: LocalAccount | undefined
  readonly chainId?: number | undefined
}
```

Re-exported from [`devnet/viem/safeWallet`](viem/safeWallet.md#safewalletoptions).

**Members**

- `owners`: The owners whose keys the wallet signs with. A new Safe has exactly these owners; an existing one (`address`)
  must count each of them among its owners. The first proposes, and confirms each proposal as it makes it.
- `threshold`: How many confirmations a new Safe needs: 1 by default. An existing Safe keeps its own.
- `version`: The Safe version a new Safe runs: `"1.4.1"` by default. An existing Safe keeps its own.
- `l2`: Whether a new Safe uses the L2 singleton, which logs every execution in full. `false` by default.
- `saltNonce`: The salt nonce of a new Safe's proxy; random by default.
- `address`: An existing Safe to act for, instead of deploying one.
- `autoExecute`: Whether a proposal executes as soon as it has enough confirmations. `false` by default.
- `safeTxGas`: The `safeTxGas` of each proposal: 0 by default, so a failing call reverts the whole execution. With more, the
  execution is mined and logs `ExecutionFailure` instead.
- `executor`: The account that pays for the deploy and the executions; the client's account by default.
- `chainId`: The chain id the wallet reports; the chain's own by default.

### SafeWalletVersion

Since 0.0.1. Stability: unstable.

The Safe versions a Safe wallet runs on.

```ts
type SafeWalletVersion = "1.3.0" | "1.4.1"
```

Re-exported from [`devnet/viem/safeWallet`](viem/safeWallet.md#safewalletversion).

### SendParameters

Since 0.0.1. Stability: unstable.

The transaction `send` sends: a local account signs it, an address (impersonated or unlocked) has the node sign
it.

```ts
type SendParameters = Omit<TransactionRequest, "from"> & {
  readonly account?: Account | Address | undefined
  readonly mine?: "auto" | "now" | undefined
  readonly timeout?: number | undefined
}
```

Re-exported from [`devnet/viem/actions/send`](viem/actions/send.md#sendparameters).

**Members**

- `account`: The sender; the client's account by default.
- `mine`: `"auto"` (the default) waits for the node to mine the transaction; `"now"` mines a block for it, which is the
  only way to send in manual mining mode.
- `timeout`: How long `"auto"` waits for the transaction to be mined, in milliseconds: 10 000 by default.

### SendReturnType

Since 0.0.1. Stability: unstable.

The outcome of `send`.

```ts
interface SendReturnType {
  readonly hash: Hash
  readonly receipt: TransactionReceipt
}
```

Re-exported from [`devnet/viem/actions/send`](viem/actions/send.md#sendreturntype).

### SignatureCache

Since 0.0.1. Stability: unstable.

Where looked-up signatures are kept between lookups.

```ts
interface SignatureCache {
  readonly get: (selector: Hex) => Promise<ReadonlyArray<string> | undefined>
  readonly set: (selector: Hex, signatures: ReadonlyArray<string>) => Promise<void>
}
```

Re-exported from [`devnet/viem/signatures`](viem/signatures.md#signaturecache).

### SignatureLookup

Since 0.0.1. Stability: unstable.

Text signatures (`"InsufficientBalance()"`) for selectors; a selector with none maps to an empty list.

```ts
interface SignatureLookup {
  readonly lookup: (selectors: ReadonlyArray<Hex>) => Promise<ReadonlyMap<Hex, ReadonlyArray<string>>>
}
```

Re-exported from [`devnet/viem/signatures`](viem/signatures.md#signaturelookup-1).

### SimulateAtOptions

Since 0.0.1. Stability: unstable.

The calls of `simulateAt` and the time they run at: `at` (seconds), or `advance` seconds after the latest block;
by default, the time the next block would have.

```ts
type SimulateAtOptions<calls extends ReadonlyArray<unknown> = ReadonlyArray<unknown>> = {
  readonly calls: SimulateBlocksParameters<calls>["blocks"][number]["calls"]
  readonly at?: bigint | undefined
  readonly advance?: bigint | undefined
  readonly stateOverrides?: StateOverride | undefined
}
```

Re-exported from [`devnet/viem/actions/simulateAt`](viem/actions/simulateAt.md#simulateatoptions).

### SimulateAtResult

Since 0.0.1. Stability: unstable.

The result of each call of `simulateAt`, decoded with its ABI: `status`, and `result` or `error`.

```ts
type SimulateAtResult<calls extends ReadonlyArray<unknown> = ReadonlyArray<unknown>> = SimulateBlocksReturnType<
  calls
>[number]["calls"]
```

Re-exported from [`devnet/viem/actions/simulateAt`](viem/actions/simulateAt.md#simulateatresult).

### TempoDevnetActions

Since 0.0.1. Stability: unstable.

The Tempo actions under `client.devnet.tempo`, on Tempo clients only.

```ts
type TempoDevnetActions = {
  readonly devnet: { readonly tempo: TempoNamespace }
}
```

Re-exported from [`devnet/viem/decorator`](viem/decorator.md#tempodevnetactions-1).

### TempoNamespace

Since 0.0.1. Stability: unstable.

The members of `client.devnet.tempo`.

```ts
type TempoNamespace = { readonly [Name in keyof typeof tempoActions]: Bound<(typeof tempoActions)[Name]> }
```

Re-exported from [`devnet/viem/decorator`](viem/decorator.md#temponamespace).

### TempoRpcSchema

Since 0.0.1. Stability: unstable.

The Tempo methods behind `client.devnet.tempo.*`, valid on Tempo nodes only.

```ts
type TempoRpcSchema = [
  Entry<"anvil_dealTIP20", [holder: Address, token: Address, amount: Quantity], null>,
  Entry<"anvil_setFeeToken", [account: Address, token: Address], null>,
  Entry<"anvil_setValidatorFeeToken", [validator: Address, token: Address], null>,
  Entry<"anvil_setFeeAmmLiquidity", [userToken: Address, validatorToken: Address, amount: Quantity], null>,
  Entry<"anvil_tempoCreateToken", [request: Record<string, unknown>], Address>,
  Entry<"anvil_tempoConsensusIdentity", [], Record<string, unknown>>,
  Entry<"anvil_tempoRotateConsensusIdentity", [], Record<string, unknown>>,
  Entry<"consensus_getFinalization", [query: "latest" | { height: number }], unknown>,
  Entry<"consensus_getLatest", [], unknown>,
  Entry<"eth_signRawTransaction", [transaction: Hex], Hex>,
  Entry<"anvil_classifyTransaction", [transaction: Hex], Record<string, unknown>>
]
```

Re-exported from [`devnet/viem/schema`](viem/schema.md#temporpcschema).

### TransactionConditions

Since 0.0.1. Stability: unstable.

The conditions of `eth_sendRawTransactionConditional` (EIP-7796): the transaction is rejected unless they hold.

```ts
interface TransactionConditions {
  readonly knownAccounts?: Readonly<Record<Address, Hash | Readonly<Record<Hash, Hash>>>> | undefined
  readonly blockNumberMin?: bigint | undefined
  readonly blockNumberMax?: bigint | undefined
  readonly timestampMin?: bigint | undefined
  readonly timestampMax?: bigint | undefined
}
```

Re-exported from [`devnet/viem/actions/sends`](viem/actions/sends.md#transactionconditions).

**Members**

- `knownAccounts`: Storage roots, or individual slots, that the accounts must have.

### TransportHandle

Since 0.0.1. Stability: unstable.

What a devnet transport knows about its chain, on `client.transport.devnet`.

```ts
interface TransportHandle {
  readonly devnet: string | undefined
  readonly chain: string
  readonly chainId: number
  readonly family: Family
  readonly engine: string | undefined
  readonly rpcUrl: string
  readonly wsUrl: string | undefined
  readonly registry: AbiRegistry
  readonly rpcLog: RpcLog
  readonly closed: boolean
  readonly request: EIP1193RequestFn
  readonly inFlight: () => ReadonlyArray<string>
  readonly impersonations: Map<string, number>
  readonly feePayer: { current: LocalAccount | undefined }
  readonly close: () => void
  readonly guards: Array<(call: { readonly method: string; readonly params?: unknown }) => Promise<void>>
}
```

Re-exported from [`devnet/viem/transport`](viem/transport.md#transporthandle).

**Members**

- `devnet`: The devnet's identifier; `undefined` for a transport made on its own.
- `chain`: The chain's name in the devnet, such as `"app"`.
- `engine`: The node software when it is not anvil, such as `"tempo-node"`: anvil's methods are refused unsent.
- `inFlight`: The methods of the requests sent and not yet settled, oldest first.
- `impersonations`: How many times each address (lowercase) is impersonated, so nested impersonations stop once.
- `feePayer`: Tempo: the account that pays fees for this chain's transactions, client-side (`setFeePayer`); `undefined` leaves
  sponsorship to the node's `--tempo.fee-payer`.
- `close`: Stops the transport: every later request throws `ClientClosedError` without being sent.
- `guards`: Checks run on every request before it is sent; one that throws refuses the request. Modules add them, such as
  the relayer's strict interop validation.

### TxpoolContentFrom

Since 0.0.1. Stability: unstable.

The pending and queued transactions of one sender, by nonce.

```ts
interface TxpoolContentFrom {
  readonly pending: Readonly<Record<string, RpcTransaction>>
  readonly queued: Readonly<Record<string, RpcTransaction>>
}
```

Re-exported from [`devnet/viem/actions/pool`](viem/actions/pool.md#txpoolcontentfrom).

## Utils

### balanceSlotOf

Since 0.0.1. Stability: unstable.

The storage slot of `holder` for a layout.

```ts
declare function balanceSlotOf(layout: Erc20BalanceSlot, holder: Address): Hex
```

Re-exported from [`devnet/viem/actions/findErc20BalanceSlot`](viem/actions/findErc20BalanceSlot.md#balanceslotof).

### decodeRevertData

Since 0.0.1. Stability: unstable.

Decodes revert data without the network: `Error(string)`, `Panic(uint256)`, then custom errors from the registry
(the reverting address's ABI first, then every registered error), the ABIs passed, and `wellKnownErrorsAbi`.

```ts
declare function decodeRevertData(data: Hex, parameters?: DecodeParameters): DecodedRevert
```

Re-exported from [`devnet/viem/decode`](viem/decode.md#decoderevertdata).

**Example** (A require reason and a panic)

```ts
import { decodeRevertData } from "devnet/viem"

const reason = decodeRevertData(
  "0x08c379a00000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000000c4572726f72733a206e6f70650000000000000000000000000000000000000000"
)
reason // => { kind: "reason", reason: "Errors: nope" }
const panic = decodeRevertData("0x4e487b710000000000000000000000000000000000000000000000000000000000000012")
panic // => { kind: "panic", code: 18n, description: "division or modulo by zero" }
```

### deepestRevert

Since 0.0.1. Stability: unstable.

The frame a revert came from: from the root, the last failing sub-call, down to a failing frame with no failing
sub-call. `undefined` when the root did not fail.

```ts
declare function deepestRevert(trace: CallTrace): CallTrace | undefined
```

Re-exported from [`devnet/viem/actions/tracing`](viem/actions/tracing.md#deepestrevert).

### formatTrace

Since 0.0.1. Stability: unstable.

Prints a trace as a tree, like `cast run`: gas, `Label::function(args)`, events, and how each frame ended.
Deterministic: no colours, no timing. `gas: false` leaves gas out, `logs: false` events, and frames deeper than
`maxDepth` print as `…`.

```ts
declare function formatTrace(
  trace: CallTrace,
  options?: {
    readonly gas?: boolean | undefined
    readonly logs?: boolean | undefined
    readonly maxDepth?: number | undefined
  }
): string
```

Re-exported from [`devnet/viem/actions/tracing`](viem/actions/tracing.md#formattrace).

**Example** (A call that reverted)

```ts
import { formatTrace } from "devnet/viem"

const text = formatTrace({
  type: "CALL",
  from: "0x0000000000000000000000000000000000000001",
  to: "0x0000000000000000000000000000000000000002",
  label: "Vault",
  gas: BigInt(100000),
  gasUsed: BigInt(21500),
  input: "0xb6b55f25",
  error: "execution reverted",
  call: { functionName: "deposit", args: [BigInt(100)] },
  revert: { kind: "reason", reason: "paused" }
})
text // => "[21500] Vault::deposit(100)\n└─ ← [Revert] paused"
```

### getRevertData

Since 0.0.1. Stability: unstable.

The revert data in an error's cause chain: the first hex `data` on an RPC error (also `data.data`), a viem
`ContractFunctionRevertedError`'s `raw`, a decoded `frame`'s data, a trace attached by `traceOnFailure`, or a
`DevnetError`'s reason. A hex string is its own data.

```ts
declare function getRevertData(error: unknown): Hex | undefined
```

Re-exported from [`devnet/viem/decode`](viem/decode.md#getrevertdata).

### getTrace

Since 0.0.1. Stability: unstable.

The trace `traceOnFailure` attached to a failed request, found anywhere in the error's cause chain.

```ts
declare function getTrace(error: unknown): CallTrace | undefined
```

Re-exported from [`devnet/viem/actions/tracing`](viem/actions/tracing.md#gettrace).

### isLinked

Since 0.0.1. Stability: unstable.

Whether bytecode has no library placeholders left.

```ts
declare function isLinked(bytecode: Hex): boolean
```

Re-exported from [`devnet/viem/artifact`](viem/artifact.md#islinked).

**Example** (A placeholder is 40 characters between `__$` and `$__`)

```ts
import { isLinked } from "devnet/viem"

isLinked("0x6080") // => true
isLinked(`0x73__$${"ab".repeat(17)}$__63`) // => false
```

### linkBytecode

Since 0.0.1. Stability: unstable.

Writes library addresses over their placeholders. A library is named `"File.sol:Library"` (the file may be given
by its end, such as `"Linked.sol"` for `"project/contracts/Linked.sol"`) or by its bare name when only one library
has it; a placeholder left unfilled throws `UnlinkedBytecodeError` naming every missing library.

```ts
declare function linkBytecode(bytecode: Hex, references: LinkReferences | undefined, libraries?: Libraries): Hex
```

Re-exported from [`devnet/viem/artifact`](viem/artifact.md#linkbytecode).

**Example** (Linking one library)

```ts
import { linkBytecode } from "devnet/viem"

const bytecode = `0x73__$${"ab".repeat(17)}$__63` as const
const linked = linkBytecode(bytecode, { "Linked.sol": { MathLib: [{ start: 1, length: 20 }] } }, {
  MathLib: "0x00000000000000000000000000000000000000aa"
})
linked // => "0x7300000000000000000000000000000000000000aa63"
```

### predictAddress

Since 0.0.1. Stability: unstable.

The address a deploy gives: CREATE2 through a deployer (the deterministic deployer by default) with a salt, or
CREATE from an account at a nonce.

```ts
declare function predictAddress(
  parameters: {
    readonly kind?: "create2" | undefined
    readonly artifact: Artifact
    readonly args?: ReadonlyArray<unknown> | undefined
    readonly salt: Hex
    readonly deployer?: Address | undefined
    readonly libraries?: Libraries | undefined
  } | { readonly kind: "create"; readonly from: Address; readonly nonce: bigint }
): Address
```

Re-exported from [`devnet/viem/actions/deploy`](viem/actions/deploy.md#predictaddress).

**Example** (The CREATE address of an account's first deploy)

```ts
import { predictAddress } from "devnet/viem"

const address = predictAddress({
  kind: "create",
  from: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  nonce: BigInt(0)
})
address // => "0x5FbDB2315678afecb367f032d93F642f64180aa3"
```
