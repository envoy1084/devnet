# Tracing a reverted call

Start with the error data returned by the failing call. If a router or smart account forwarded the call, inspect
the deepest reverting frame to find the contract whose ABI can decode the error.

Keep the hash for a mined transaction. For a simulation that failed before submission, trace the call with the
original sender and value.

## Before you start

- Contracts deployed through a chain handle, or labelled. See
  [Deploy contracts from artifacts](../01_deploy-contracts-from-artifacts/index.md).

The examples deploy a mock ERC-20 labelled `USDC` and a `Vault` whose `deposit` pulls tokens with
`transferFrom`. They load the artifacts as in the deploy guide:

```ts
// src/contracts.ts
import { loadFoundryArtifact } from "devnet/artifacts"
import { parseAbi } from "viem"

export const Vault = await loadFoundryArtifact({ out: "out", contract: "Vault.sol:Vault" }, {
  abi: parseAbi([
    "constructor(address asset)",
    "function asset() view returns (address)",
    "function balanceOf(address owner) view returns (uint256)",
    "function deposit(uint256 amount)",
    "function withdraw(uint256 amount)",
    "event Deposited(address indexed owner, uint256 amount)",
    "event Withdrawn(address indexed owner, uint256 amount)",
    "error Insufficient(uint256 available, uint256 required)"
  ])
})
export const Token = await loadFoundryArtifact({ out: "out", contract: "Token.sol:Token" })
```

## Read the revert of a failed send

In this example the vault calls the token contract on the user's behalf. A failure in `transferFrom` can appear
as a failed deposit at the top of the trace.

A chain handle's `send` traces a reverted transaction and names the deepest call that failed. Its error is a
`DevnetError` whose reason is `ContractReverted`:

```ts
// scripts/send.ts
import { createDevnet, defineDevnet, ethereum, isDevnetError } from "devnet"
import { encodeFunctionData, parseUnits } from "viem"

import { Token, Vault } from "../src/contracts.ts"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
const usdc = await devnet.l1.deploy({ artifact: Token, label: "USDC" })
const vault = await devnet.l1.deploy({ artifact: Vault, args: [usdc.address] })

try {
  await devnet.l1.send({
    to: vault.address,
    data: encodeFunctionData({ abi: vault.abi, functionName: "deposit", args: [parseUnits("100", 6)] }),
    gas: 200_000n
  })
} catch (error) {
  if (isDevnetError(error) && error.reason._tag === "ContractReverted") {
    console.log(error.message)
    console.log(error.reason.label, error.reason.functionName, error.reason.errorName)
  }
}
```

```text
[l1] USDC.transferFrom reverted: ERC20InsufficientAllowance(0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512, 0, 100000000)
USDC transferFrom ERC20InsufficientAllowance
```

The vault called the token, and the token reverted: the error names `USDC.transferFrom`, not `Vault.deposit`.
The reason also has `address`, `args`, `reason` (for `Error(string)` and panics) and the raw `data`.

`gas` makes `send` skip viem's estimate, so the transaction is mined and reverts on chain. Without it the
estimate fails first and the reason's message holds the raw revert data; decode it with `decodeRevert`.

## Decode any revert

[`decodeRevert`](../../../reference/viem/decode.md#decoderevert) finds the revert data anywhere in an error's cause
chain and decodes it with the chain's ABI registry. It works on viem's errors as well as devnet's:

```ts
// scripts/decode.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { decodeRevert } from "devnet/viem"
import { parseUnits } from "viem"

import { Token, Vault } from "../src/contracts.ts"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
const usdc = await devnet.l1.deploy({ artifact: Token, label: "USDC" })
const vault = await devnet.l1.deploy({ artifact: Vault, args: [usdc.address] })

try {
  await devnet.l1.client.writeContract({
    address: vault.address,
    abi: vault.abi,
    functionName: "deposit",
    args: [parseUnits("100", 6)]
  })
} catch (error) {
  console.log(await decodeRevert(error, { client: devnet.l1.client }))
}
```

```text
{
  kind: 'custom',
  errorName: 'ERC20InsufficientAllowance',
  args: [ '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512', 0n, 100000000n ],
  selector: '0xfb8f41b2',
  signature: 'ERC20InsufficientAllowance(address,uint256,uint256)',
  contract: 'USDC',
  source: 'registry'
}
```

viem alone reports `Unable to decode signature "0xfb8f41b2"` here, because the error is declared by the token,
not by the vault ABI the call used. The registry knows every contract the chain deployed or labelled, so
`contract` names the one that declares the error.

`kind` is `"custom"`, `"reason"` (`Error(string)`), `"panic"` (with what the code means), `"unknown"` (data
nothing decodes) or `"empty"`. The result is `undefined` when the error holds no revert data.

Custom errors are decoded in this order:

1. the reverting contract's registered ABI;
2. every error in the registry;
3. the ABIs you pass in `abis`;
4. well-known errors of OpenZeppelin v5, Solady and the ERC-4337 EntryPoint;
5. a public signature database, only when you pass `lookup`.

> [!CAUTION]
> **`lookup` sends the error's selector to a public service.** `signatureLookup()` asks Sourcify's signature
> database over the network; decoding is offline without it. Pass `cache: fileSignatureCache()` from
> `devnet/artifacts` to keep answers on disk and ask once per selector.

```ts
// src/decodeOnline.ts
import { fileSignatureCache } from "devnet/artifacts"
import { decodeRevert, signatureLookup } from "devnet/viem"

const lookup = signatureLookup({ cache: fileSignatureCache() })

export const decodeOnline = (error: unknown) => decodeRevert(error, { lookup })
```

## Read the trace of a failing call

A devnet chain's client traces every call and estimate that reverts, on the same state, before the error reaches
you. [`getTrace`](../../../reference/viem/actions/tracing.md#gettrace) returns that trace from the error, and
[`formatTrace`](../../../reference/viem/actions/tracing.md#formattrace) prints it like `cast run`:

```ts
// scripts/trace-failure.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { deepestRevert, formatTrace, getTrace } from "devnet/viem"
import { parseUnits } from "viem"

import { Token, Vault } from "../src/contracts.ts"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
const usdc = await devnet.l1.deploy({ artifact: Token, label: "USDC" })
const vault = await devnet.l1.deploy({ artifact: Vault, args: [usdc.address] })

try {
  await devnet.l1.client.writeContract({
    address: vault.address,
    abi: vault.abi,
    functionName: "deposit",
    args: [parseUnits("100", 6)]
  })
} catch (error) {
  const trace = getTrace(error)
  if (trace !== undefined) {
    console.log(formatTrace(trace))
    console.log(formatTrace(deepestRevert(trace)!, { logs: false }))
  }
}
```

```text
[28484] Vault::deposit(100000000)
├─ [3624] USDC::transferFrom(0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266, 0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512, 100000000)
│  └─ ← [Revert] ERC20InsufficientAllowance(0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512, 0, 100000000)
└─ ← [Revert] ERC20InsufficientAllowance(0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512, 0, 100000000)
[3624] USDC::transferFrom(0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266, 0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512, 100000000)
└─ ← [Revert] ERC20InsufficientAllowance(0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512, 0, 100000000)
```

Each line shows the gas used, `Label::function(arguments)`, and how the frame ended. A contract with no label
shows its address, and a call with no known ABI shows its selector.

[`deepestRevert`](../../../reference/viem/actions/tracing.md#deepestrevert) walks from the root to the last failing
sub-call that has no failing sub-call of its own: the frame the revert came from.

The client rethrows the original error with its class unchanged. The trace text is also appended to the message
of the node's error in the cause chain, under `Trace:` and `Reverted in:`.

## Trace a transaction or a call

`client.devnet.traceTransaction` traces a mined transaction, and `traceCall` runs a call on a block's state
without mining it. Both return the decoded call tree:

```ts
// scripts/trace.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { formatTrace } from "devnet/viem"
import { encodeFunctionData, parseUnits } from "viem"

import { Token, Vault } from "../src/contracts.ts"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
const client = devnet.l1.client
const usdc = await devnet.l1.deploy({ artifact: Token, label: "USDC" })
const vault = await devnet.l1.deploy({ artifact: Vault, args: [usdc.address] })
const amount = parseUnits("100", 6)

const token = { address: usdc.address, abi: usdc.abi }
await client.writeContractSync({ ...token, functionName: "mint", args: [client.account.address, amount] })
await client.writeContractSync({ ...token, functionName: "approve", args: [vault.address, amount] })
const receipt = await client.writeContractSync({
  address: vault.address,
  abi: vault.abi,
  functionName: "deposit",
  args: [amount]
})

console.log(formatTrace(await client.devnet.traceTransaction({ hash: receipt.transactionHash })))

const withdraw = encodeFunctionData({ abi: vault.abi, functionName: "withdraw", args: [amount * 2n] })
const call = await client.devnet.traceCall({
  request: { from: client.account.address, to: vault.address, data: withdraw }
})
console.log(formatTrace(call, { gas: false }))
```

```text
[75975] Vault::deposit(100000000)
├─ emit Deposited({ owner: 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266, amount: 100000000 })
├─ [36462] USDC::transferFrom(0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266, 0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512, 100000000)
│  ├─ emit Transfer({ from: 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266, to: 0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512, value: 100000000 })
│  └─ ← [Return] true
└─ ← [Stop]
Vault::withdraw(200000000)
└─ ← [Revert] Insufficient(100000000, 200000000)
```

Each frame lists its events first, then its sub-calls, then how it ended, so the order is not execution order.
`formatTrace` takes `gas: false`, `logs: false`, and `maxDepth` to print deeper frames as `…`.

The trace is a [`CallTrace`](../../../reference/viem/actions/tracing.md#calltrace): each frame has `label`, `call`
(function, arguments and result), `revert`, decoded `logs` and its sub-`calls`. Read it in code to check, for
example, which contract a call reached.

`traceCall` takes `block` (a tag or a number) and `stateOverride`. Both actions take `abis` for contracts the
registry does not know.

## Decode logs

[`decodeLogs`](../../../reference/viem/decode.md#decodelogs) decodes a receipt's logs with the registry and adds each
emitter's label:

```ts
// src/logs.ts
import { decodeLogs } from "devnet/viem"
import type { Client, TransactionReceipt } from "viem"

export const printLogs = (client: Client, receipt: TransactionReceipt) => {
  for (const log of decodeLogs(client, receipt.logs)) console.log(log.label, log.eventName, log.args)
}
```

For the deposit in the previous section, it prints:

```text
USDC Transfer {
  from: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
  to: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512',
  value: 100000000n
}
Vault Deposited {
  owner: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
  amount: 100000000n
}
```

A log nothing decodes keeps its raw `topics` and `data`.

## Read the last JSON-RPC calls

Each chain's transport keeps its last 200 JSON-RPC calls, with their outcome and timing:

```ts
// scripts/rpc-log.ts
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { parseUnits } from "viem"

import { Token, Vault } from "../src/contracts.ts"

await using devnet = await createDevnet(defineDevnet({ chains: { l1: ethereum() } }))
const usdc = await devnet.l1.deploy({ artifact: Token, label: "USDC" })
const vault = await devnet.l1.deploy({ artifact: Vault, args: [usdc.address] })
const deposit = {
  address: vault.address,
  abi: vault.abi,
  functionName: "deposit",
  args: [parseUnits("100", 6)]
} as const
// Collect the trace even when the original call fails. Preserve that failure for the test runner.
try {
  await devnet.l1.client.writeContract(deposit)
} finally {
  for (const call of devnet.l1.transport.rpcLog.tail(4)) {
    console.log(call.method, call.outcome, call.error?.code ?? "", call.error?.message ?? "")
  }
}
```

```text
eth_fillTransaction ok
eth_sendRawTransactionSync ok
eth_fillTransaction error 3 RPC Request failed.
debug_traceCall ok
```

The last two calls are the deposit's failed fill and the trace the client took of it. Parameters are kept as
JSON cut to 2 KB, with URLs reduced to their host.

In tests, you rarely read the log by hand. A failing `devnetTest` gets a report with the decoded revert, the
deepest reverting frame and the JSON-RPC calls since the test began. See [Test with Vitest](../../02_testing/02_test-with-vitest/index.md).

## Using Effect

The `Trace` module runs the same actions on a chain handle: `Trace.transaction`, `Trace.call`,
`Trace.decodeRevert` (an `Option`), and `Trace.format`:

```ts
// src/traceDeposit.ts
import { Chain, Devnet, Trace } from "devnet/effect"
import { Effect } from "effect"
import type { Hash } from "viem"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }) {}

export const printTrace = (hash: Hash) =>
  Effect.gen(function*() {
    const l1 = yield* Devnet.chain(Local, "l1")
    const trace = yield* Trace.transaction(l1, hash)
    yield* Effect.log(Trace.format(trace, { gas: false }))
  })
```

A failed `l1.send` fails with the same `ContractReverted` reason as the Promise API.

## Common errors

### viem reports `Unable to decode signature`

The revert comes from a contract whose ABI the call did not use, such as a token the contract called. Pass the
error to `decodeRevert`, or deploy or `label` the other contract with its ABI so the registry knows its errors.

### `decodeRevert` returns `kind: "unknown"`

No registered ABI, passed ABI or well-known error declares the selector. Label the contract with its ABI, pass
`abis`, or pass a `lookup`.

### The trace shows a different revert than the error

The client traces a call that names no block on `latest`. A call that depends on a transaction not mined yet
(sent with `writeContract` and not awaited to its receipt) can be traced on the state before it. Wait for
receipts, with `writeContractSync` or the handle's `send`, before the next call.

### `TraceUnavailableError`

The node has no `debug_traceTransaction` or `debug_traceCall`, or lacks the call tracer. anvil 1.10.1 has both;
a container node or a remote RPC may not.

### `Transaction 0x… reverted.` with no frame

`send` could not trace the transaction, for example on a pruned or forked block, so `TransactionRevertedError`'s
`frame` is `undefined`. The cause holds the tracing error.

### A trace line ends in `trace unavailable: …`

The client tried to trace the failing call and the trace failed. The original error is unchanged; the line says
why the trace is missing.

## Related guides

- [Assert on chain results](../04_assert-on-chain-results/index.md)
- [Test with Vitest](../../02_testing/02_test-with-vitest/index.md): failure reports for every failing test
- [Errors](../../10_debugging/02_errors/index.md)
- [`devnet/viem` tracing reference](../../../reference/viem/actions/tracing.md)
