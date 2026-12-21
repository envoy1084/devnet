# devnet/modules/capture

Captured state: the code and storage a set of sample calls reads on a real chain, copied to the same addresses on
a devnet chain, so tests run against real contracts without forking at test time.

During setup, `capture` forks the source at a pinned block, runs each sample under geth's `prestateTracer`, copies
the accounts and slots the samples touched (code, storage, nonces; balances on request), runs `install`, then
checks the copy: each listed contract has the source's code, and each sample call gives the same result as on the
source. A read script (`reads`) adds every call it makes as a sample, and with `ccipRead` the gateway answers it
gets are kept and replayed. The fork stops when setup ends; the result is cached with the chain's state, so later
runs never fork.

```ts
import { … } from "devnet/modules/capture"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Models](#models) · [Utils](#utils)

## Constructors

### capture

Since 0.0.1. Stability: unstable.

Captures real contracts' state into the chains it lists: fork the source at a pinned block, trace the sample
calls, copy what they read, run `install`, verify.

**Details**

The cache key holds the source's block, the samples, contracts, exclusions and the text of `install`, of a
samples function and of `reads`, never the URL or headers: changing one rebuilds the capture, changing the URL does
not.

`reads` runs a script against the fork, such as your SDK's own reads: every `eth_call` its client sends (or a client
built on its `transport`) becomes a sample, labelled `read <n>`, so the copy holds every slot those calls touched.
With `ccipRead: true` the gateway answers its CCIP-Read lookups get are stored with the capture, keyed by gateway
URL, sender and calldata: the chain's own clients (`chain.client`, `chain.use`) answer those lookups themselves,
without the network, and `ccipRead` on the outputs is viem's option for a client of your own, such as an SDK's
(`createPublicClient({ transport, ccipRead: l1.capture.ccipRead })`). A lookup with no recorded answer fails
closed with `GatewayUnrecorded`, naming its URLs, sender and calldata, before any request leaves the process:
`ccipRead: { network: true }` lets it reach its gateways instead. A gateway that answers by calldata alone, such as
a DNSSEC oracle asked by whichever resolver forwarded the query, goes in `ccipRead: { anySender: [url] }` (the URL
as the contract names it), so its answers match a lookup from any sender. Gateway URLs live in the captured
contracts, so no local route could serve them without the client's help.

`install` runs after the copy with the setup context, to add mocks, fund accounts or overlay feeds. Several
captures in one devnet need distinct `name`s.

**Gotchas**

The copy holds only what the samples read: a call the samples did not make may read a slot that is missing (zero)
on the copy, which `CaptureMismatch` reports for samples, not for other calls. A read script's calls with a state
override, or without `to`, are not samples. The replay fails closed on the chain's own clients too, so a chain that also serves
gateways of its own (another module's) needs `ccipRead: { network: true }`. Inside viem's local batch gateway (the
ENS Universal Resolver's), a failed lookup becomes that query's failure, with `GatewayUnrecorded`'s message as its
error string. Changing `ccipRead` changes the cache key, so it captures again. Results that depend on time
(staleness checks, TWAPs) can differ by design: use `verify: "code"` or exclude them. The fork runs anvil's
Ethereum rules.

```ts
declare function capture<
  const Chains extends string,
  const C extends Readonly<Record<string, ContractSpec>> = {},
  const Name extends string = "capture"
>(
  options: CaptureOptions<C> & {
    readonly name?: Name | undefined
    readonly chains: ReadonlyArray<Chains>
    readonly install?: Install | undefined
  }
): SetupModule.SetupModule<Name, Data<C>, Api, never, Chains, never, StartServices>
```

**Example** (Copy a token from mainnet)

```ts
import { capture } from "devnet/modules/capture"
import { encodeFunctionData, erc20Abi } from "viem"

const usdc = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
capture({
  chains: ["l1"],
  fork: { url: process.env.MAINNET_RPC!, blockNumber: 21_000_000n },
  samples: [{ label: "supply", to: usdc, data: encodeFunctionData({ abi: erc20Abi, functionName: "totalSupply" }) }],
  contracts: { USDC: { address: usdc, abi: erc20Abi } }
})
```

## Models

### Api

Since 0.0.1. Stability: unstable.

What `capture` adds next to its data: viem's `ccipRead` option, for a client of your own that should replay the
recorded gateway answers too, under the same rules: a lookup with no recorded answer rejects with a `DevnetError`
whose reason is `GatewayUnrecorded` (viem wraps it as the `cause` of its `OffchainLookupError`).

```ts
interface Api {
  readonly ccipRead: { readonly request: (parameters: CcipRequestParameters) => Promise<Hex> }
}
```

### CaptureOptions

Since 0.0.1. Stability: unstable.

The options of a capture, shared by `capture` and `runCapture`.

```ts
interface CaptureOptions<
  C extends Readonly<Record<string, ContractSpec>> = Readonly<Record<string, ContractSpec>>
> {
  readonly fork: CaptureSource
  readonly samples?:
    | ReadonlyArray<Sample>
    | ((fork: { readonly client: Client }) => ReadonlyArray<Sample> | PromiseLike<ReadonlyArray<Sample>>)
    | undefined
  readonly reads?: ((fork: ReadContext) => unknown) | undefined
  readonly ccipRead?:
    | boolean
    | {
      readonly anySender?: ReadonlyArray<string> | undefined
      readonly network?: boolean | undefined
    }
    | undefined
  readonly contracts?: C | undefined
  readonly exclude?:
    | ReadonlyArray<{ readonly address: Address; readonly slots?: ReadonlyArray<Hex> | "all" | undefined }>
    | undefined
  readonly copy?: { readonly balances?: boolean | undefined; readonly nonces?: boolean | undefined } | undefined
  readonly verify?: "samples" | "code" | undefined
}
```

**Members**

- `samples`: The calls (or transactions) whose prestate to copy; a function gets a client of the fork to find them.
- `reads`: A read script, run once against the fork: every `eth_call` its client (or a client built on its transport)
  sends becomes a sample, and the slots and code it reads directly are copied too.
- `ccipRead`: Keep the CCIP-Read gateway answers the read script gets, and replay them on the chain's clients; a lookup with
  no recorded answer fails with `GatewayUnrecorded`. The object form records too, and sets how lookups match.
- `ccipRead.anySender`: Gateway URLs, as the contracts name them, that answer by calldata alone (such as a DNSSEC oracle): a
  recorded answer from one matches a lookup from any sender.
- `ccipRead.network`: Let a lookup with no recorded answer reach its gateways instead of failing. Off by default.
- `contracts`: Contracts that must exist after copying, with the source's code: they become labelled outputs.
- `exclude`: Accounts, or some of their slots, to leave out of the copy.
- `copy`: Whether to copy balances (off by default) and nonces (on by default).
- `verify`: `"samples"` (default) re-runs each call sample on the copy; `"code"` checks the contracts' code only.

### CaptureReport

Since 0.0.1. Stability: unstable.

What a capture did.

```ts
interface CaptureReport {
  readonly source: { readonly chainId: number; readonly blockNumber: bigint; readonly timestamp: bigint }
  readonly accounts: number
  readonly slots: number
  readonly samples: ReadonlyArray<{ readonly label: string; readonly verified: boolean }>
  readonly codeHashes: Readonly<Record<string, Hex>>
  readonly gateways: ReadonlyArray<GatewayAnswer>
}
```

**Members**

- `source`: The source chain, the pinned block and that block's timestamp, in seconds.
- `codeHashes`: The code hash of each listed contract, by label.
- `gateways`: The gateway answers the read script got, with `ccipRead`.

### CaptureSource

Since 0.0.1. Stability: unstable.

Where a capture forks from: an RPC URL (its keys stay secret: never in logs, errors or cache keys) and a pinned
block.

```ts
interface CaptureSource {
  readonly url: string | Redacted.Redacted<string>
  readonly blockNumber: bigint
  readonly headers?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
}
```

### ContractSpec

Since 0.0.1. Stability: unstable.

A contract a capture must leave: its address and ABI.

```ts
interface ContractSpec {
  readonly address: Address
  readonly abi: Abi
}
```

### Data

Since 0.0.1. Stability: unstable.

What `capture` leaves on a chain: each listed contract under its label, where the state came from, and the
gateway answers it replays.

```ts
type Data<C> =
  & { readonly [L in keyof C & string]: ContractRef.ContractRef<C[L] extends ContractSpec ? C[L]["abi"] : Abi, L> }
  & {
    readonly source: {
      readonly chainId: number
      readonly blockNumber: bigint
      readonly timestamp?: bigint | undefined
    }
    readonly accounts: number
    readonly slots: number
    readonly gateways: ReadonlyArray<GatewayAnswer>
  }
```

**Members**

- `source`: The source chain, the pinned block and its timestamp (absent from a capture an earlier devnet cached).
- `gateways`: The CCIP-Read answers recorded with `ccipRead`, which the chain's clients answer themselves.

### GatewayAnswer

Since 0.0.1. Stability: unstable.

A CCIP-Read gateway's answer a capture recorded: the contract that asked, the calldata, the URLs it named, and the
response.

```ts
interface GatewayAnswer extends RecordedAnswer {}
```

### ReadContext

Since 0.0.1. Stability: unstable.

What a read script gets: a client of the fork that records the calls it sends, its transport for a client of your
own (such as an SDK's), and the `ccipRead` option that records gateway answers for that client.

```ts
interface ReadContext extends RecordingContext {}
```

### Sample

Since 0.0.1. Stability: unstable.

A sample: a call to run on the source (it must also succeed or fail the same way on the copy), or a historical
transaction whose prestate to copy.

```ts
type Sample =
  | {
    readonly label: string
    readonly to: Address
    readonly data: Hex
    readonly from?: Address | undefined
    readonly value?: bigint | undefined
  }
  | { readonly label: string; readonly transaction: Hash }
```

### StartServices

Since 0.0.1. Stability: unstable.

The services a capture needs to start its fork: what `Devnet.layer` already needs.

```ts
type StartServices =
  | Backend.Backend
  | Binary.Binary
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient
```

## Utils

### runCapture

Since 0.0.1. Stability: unstable.

Captures into a running chain directly, without a module: for tools that write the result as a state file.

```ts
declare function runCapture(
  options: CaptureOptions,
  target: Chain.Handle<string, any>
): Effect.Effect<CaptureReport, DevnetError.DevnetError, StartServices>
```
