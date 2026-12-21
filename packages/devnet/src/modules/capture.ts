/**
 * Captured state: the code and storage a set of sample calls reads on a real chain, copied to the same addresses on
 * a devnet chain, so tests run against real contracts without forking at test time.
 *
 * During setup, `capture` forks the source at a pinned block, runs each sample under geth's `prestateTracer`, copies
 * the accounts and slots the samples touched (code, storage, nonces; balances on request), runs `install`, then
 * checks the copy: each listed contract has the source's code, and each sample call gives the same result as on the
 * source. A read script (`reads`) adds every call it makes as a sample, and with `ccipRead` the gateway answers it
 * gets are kept and replayed. The fork stops when setup ends; the result is cached with the chain's state, so later
 * runs never fork.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import type * as HttpClient from "effect/http/HttpClient"
import type * as Path from "effect/Path"
import * as Redacted from "effect/Redacted"
import type * as Scope from "effect/Scope"
import { createHash } from "node:crypto"
import {
  type Abi,
  type Address,
  type CcipRequestParameters,
  type Client,
  createClient,
  type Hash,
  type Hex,
  http,
  keccak256
} from "viem"
import { getBlock, getCode } from "viem/actions"

import * as Anvil from "../effect/Anvil.ts"
import type * as Backend from "../effect/Backend.ts"
import type * as Binary from "../effect/Binary.ts"
import type * as Chain from "../effect/Chain.ts"
import type * as ContractRef from "../effect/ContractRef.ts"
import * as DevnetError from "../effect/DevnetError.ts"
import * as Family from "../effect/Family.ts"
import { use } from "../effect/internal/chainUse.ts"
import type { SetupContext } from "../effect/internal/setupContextTypes.ts"
import * as SetupModule from "../effect/SetupModule.ts"
import * as Source from "../effect/Source.ts"
import { request } from "../viem/internal/request.ts"
import { copy } from "./internal/capture/copy.ts"
import {
  ccipReadOf,
  type GatewayAnswer as RecordedAnswer,
  replay,
  type ReplayRules
} from "./internal/capture/gateways.ts"
import { exclude, merge, type Prestate, type TracerResult } from "./internal/capture/prestate.ts"
import { type ReadContext as RecordingContext, record } from "./internal/capture/reads.ts"
import { type Outcome, outcomeOf } from "./internal/capture/verify.ts"

/**
 * A sample: a call to run on the source (it must also succeed or fail the same way on the copy), or a historical
 * transaction whose prestate to copy.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Sample =
  | {
    readonly label: string
    readonly to: Address
    readonly data: Hex
    readonly from?: Address | undefined
    readonly value?: bigint | undefined
  }
  | { readonly label: string; readonly transaction: Hash }

/**
 * Where a capture forks from: an RPC URL (its keys stay secret: never in logs, errors or cache keys) and a pinned
 * block.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface CaptureSource {
  readonly url: string | Redacted.Redacted<string>
  readonly blockNumber: bigint
  readonly headers?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
}

/**
 * The options of a capture, shared by `capture` and `runCapture`.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface CaptureOptions<
  C extends Readonly<Record<string, ContractSpec>> = Readonly<Record<string, ContractSpec>>
> {
  readonly fork: CaptureSource
  /** The calls (or transactions) whose prestate to copy; a function gets a client of the fork to find them. */
  readonly samples?:
    | ReadonlyArray<Sample>
    | ((fork: { readonly client: Client }) => ReadonlyArray<Sample> | PromiseLike<ReadonlyArray<Sample>>)
    | undefined
  /**
   * A read script, run once against the fork: every `eth_call` its client (or a client built on its transport)
   * sends becomes a sample, and the slots and code it reads directly are copied too.
   */
  readonly reads?: ((fork: ReadContext) => unknown) | undefined
  /**
   * Keep the CCIP-Read gateway answers the read script gets, and replay them on the chain's clients; a lookup with
   * no recorded answer fails with `GatewayUnrecorded`. The object form records too, and sets how lookups match.
   */
  readonly ccipRead?:
    | boolean
    | {
      /**
       * Gateway URLs, as the contracts name them, that answer by calldata alone (such as a DNSSEC oracle): a
       * recorded answer from one matches a lookup from any sender.
       */
      readonly anySender?: ReadonlyArray<string> | undefined
      /** Let a lookup with no recorded answer reach its gateways instead of failing. Off by default. */
      readonly network?: boolean | undefined
    }
    | undefined
  /** Contracts that must exist after copying, with the source's code: they become labelled outputs. */
  readonly contracts?: C | undefined
  /** Accounts, or some of their slots, to leave out of the copy. */
  readonly exclude?:
    | ReadonlyArray<{ readonly address: Address; readonly slots?: ReadonlyArray<Hex> | "all" | undefined }>
    | undefined
  /** Whether to copy balances (off by default) and nonces (on by default). */
  readonly copy?: { readonly balances?: boolean | undefined; readonly nonces?: boolean | undefined } | undefined
  /** `"samples"` (default) re-runs each call sample on the copy; `"code"` checks the contracts' code only. */
  readonly verify?: "samples" | "code" | undefined
}

/**
 * A CCIP-Read gateway's answer a capture recorded: the contract that asked, the calldata, the URLs it named, and the
 * response.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface GatewayAnswer extends RecordedAnswer {}

/**
 * What a read script gets: a client of the fork that records the calls it sends, its transport for a client of your
 * own (such as an SDK's), and the `ccipRead` option that records gateway answers for that client.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface ReadContext extends RecordingContext {}

/**
 * A contract a capture must leave: its address and ABI.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface ContractSpec {
  readonly address: Address
  readonly abi: Abi
}

/**
 * What a capture did.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface CaptureReport {
  /** The source chain, the pinned block and that block's timestamp, in seconds. */
  readonly source: { readonly chainId: number; readonly blockNumber: bigint; readonly timestamp: bigint }
  readonly accounts: number
  readonly slots: number
  readonly samples: ReadonlyArray<{ readonly label: string; readonly verified: boolean }>
  /** The code hash of each listed contract, by label. */
  readonly codeHashes: Readonly<Record<string, Hex>>
  /** The gateway answers the read script got, with `ccipRead`. */
  readonly gateways: ReadonlyArray<GatewayAnswer>
}

/**
 * The services a capture needs to start its fork: what `Devnet.layer` already needs.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type StartServices =
  | Backend.Backend
  | Binary.Binary
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient

const failed = (description: string, label = "capture") =>
  new DevnetError.DevnetError({
    module: "capture",
    method: "capture",
    reason: new DevnetError.DeployFailed({ label, module: "capture", cause: new Error(description) })
  })

const mismatch = (sample: string, expected: Outcome, actual: Outcome) =>
  new DevnetError.DevnetError({
    module: "capture",
    method: "capture",
    reason: new DevnetError.CaptureMismatch({ sample, expected, actual })
  })

const codeMismatch = (label: string, address: Address, expected: Hex, actual: Hex) =>
  new DevnetError.DevnetError({
    module: "capture",
    method: "capture",
    reason: new DevnetError.CodeMismatch({ label, address, expected, actual })
  })

const secret = (
  value: string | Redacted.Redacted<string>
) => (Redacted.isRedacted(value) ? value : Redacted.make(value))

// A fork of the source at the pinned block, for the current scope.
const startFork = Effect.fnUntraced(function*(source: CaptureSource) {
  const fs = yield* FileSystem.FileSystem
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "devnet-capture-" })
  const instance = yield* Anvil.start({
    chain: "capture-source",
    family: Family.ethereum,
    hardfork: "mainnet",
    chainId: undefined,
    source: Source.fork({
      url: secret(source.url),
      blockNumber: source.blockNumber,
      headers: Object.fromEntries(Object.entries(source.headers ?? {}).map(([name, value]) => [name, secret(value)]))
    }),
    options: {},
    timestampInterval: 12,
    directory: `${directory}/fork`
  })
  return { instance, client: createClient({ transport: http(instance.rpcUrl, { maxResponseBodySize: false }) }) }
})

const isCall = (sample: Sample): sample is Extract<Sample, { readonly to: Address }> => "to" in sample

const traceOf = (client: Client, sample: Sample) =>
  isCall(sample)
    ? request<TracerResult>(client, "debug_traceCall", [
      {
        to: sample.to,
        data: sample.data,
        ...(sample.from === undefined ? {} : { from: sample.from }),
        ...(sample.value === undefined ? {} : { value: `0x${sample.value.toString(16)}` })
      },
      "latest",
      { tracer: "prestateTracer" }
    ])
    : request<TracerResult>(client, "debug_traceTransaction", [sample.transaction, { tracer: "prestateTracer" }])

const codeHashOf = (client: Client, address: Address) =>
  use(client, (scoped) => getCode(scoped, { address })).pipe(
    Effect.map((code) => (code === undefined ? undefined : keccak256(code)))
  )

/**
 * The capture pipeline on a target chain's client: fork, trace, copy, then (after `install`) verify.
 */
const pipeline = Effect.fnUntraced(function*(
  options: CaptureOptions,
  target: Client,
  install: Effect.Effect<void, DevnetError.DevnetError>
) {
  const fork = yield* startFork(options.fork)
  const given = typeof options.samples === "function"
    ? yield* use(
      fork.client,
      (client) =>
        Promise.resolve(
          (options.samples as (fork: { client: Client }) => ReadonlyArray<Sample> | PromiseLike<ReadonlyArray<Sample>>)(
            { client }
          )
        )
    )
    : options.samples ?? []
  const reads = options.reads
  const read = reads === undefined
    ? { calls: [], direct: [], answers: [] }
    : yield* use(fork.client, (client) => record(client, reads, isRecording(options.ccipRead)), "capture.reads")
  const samples: ReadonlyArray<Sample> = [...given, ...read.calls]

  const prestate: Prestate = new Map()
  for (const result of read.direct) merge(prestate, result)
  const expected = new Map<string, Outcome>()
  for (const sample of samples) {
    merge(prestate, yield* use(fork.client, (client) => traceOf(client, sample), `capture.trace ${sample.label}`))
    if (isCall(sample)) expected.set(sample.label, yield* use(fork.client, (client) => outcomeOf(client, sample)))
  }
  exclude(prestate, options.exclude ?? [])
  const copied = yield* use(target, (client) =>
    copy(client, prestate, {
      balances: options.copy?.balances ?? false,
      nonces: options.copy?.nonces ?? true
    }))
  yield* install

  const codeHashes: Record<string, Hex> = {}
  for (const [label, contract] of Object.entries(options.contracts ?? {})) {
    const source = yield* codeHashOf(fork.client, contract.address)
    const copiedHash = yield* codeHashOf(target, contract.address)
    if (copiedHash === undefined) {
      return yield* failed(`${contract.address} has no code after copying: no sample touched it`, label)
    }
    if (source !== copiedHash) return yield* codeMismatch(label, contract.address, source ?? "0x", copiedHash)
    codeHashes[label] = copiedHash
  }

  const verified: Array<{ readonly label: string; readonly verified: boolean }> = []
  for (const sample of samples) {
    const wanted = expected.get(sample.label)
    if (options.verify === "code" || wanted === undefined || !isCall(sample)) {
      verified.push({ label: sample.label, verified: false })
      continue
    }
    const actual = yield* use(target, (client) => outcomeOf(client, sample))
    if (actual.status !== wanted.status || actual.data !== wanted.data) {
      return yield* mismatch(sample.label, wanted, actual)
    }
    verified.push({ label: sample.label, verified: true })
  }

  const chainId = Number(yield* use(fork.client, (client) => request<Hex>(client, "eth_chainId")))
  const block = yield* use(fork.client, (client) => getBlock(client, { blockNumber: options.fork.blockNumber }))
  return {
    source: { chainId, blockNumber: options.fork.blockNumber, timestamp: block.timestamp },
    accounts: copied.accounts,
    slots: copied.slots,
    samples: verified,
    codeHashes,
    gateways: read.answers
  } satisfies CaptureReport
}, Effect.scoped)

/**
 * Captures into a running chain directly, without a module: for tools that write the result as a state file.
 *
 * @stability unstable
 * @category utils
 * @since 0.0.1
 */
export const runCapture = (
  options: CaptureOptions,
  target: Chain.Handle<string, any>
): Effect.Effect<CaptureReport, DevnetError.DevnetError, StartServices> =>
  pipeline(options, target.client, Effect.void) as never

/**
 * What `capture` leaves on a chain: each listed contract under its label, where the state came from, and the
 * gateway answers it replays.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Data<C> =
  & { readonly [L in keyof C & string]: ContractRef.ContractRef<C[L] extends ContractSpec ? C[L]["abi"] : Abi, L> }
  & {
    /** The source chain, the pinned block and its timestamp (absent from a capture an earlier devnet cached). */
    readonly source: {
      readonly chainId: number
      readonly blockNumber: bigint
      readonly timestamp?: bigint | undefined
    }
    readonly accounts: number
    readonly slots: number
    /** The CCIP-Read answers recorded with `ccipRead`, which the chain's clients answer themselves. */
    readonly gateways: ReadonlyArray<GatewayAnswer>
  }

/**
 * What `capture` adds next to its data: viem's `ccipRead` option, for a client of your own that should replay the
 * recorded gateway answers too, under the same rules: a lookup with no recorded answer rejects with a `DevnetError`
 * whose reason is `GatewayUnrecorded` (viem wraps it as the `cause` of its `OffchainLookupError`).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Api {
  readonly ccipRead: { readonly request: (parameters: CcipRequestParameters) => Promise<Hex> }
}

type Install = (ctx: SetupModule.Context<{}>) => Effect.Effect<void, DevnetError.DevnetError>

const isRecording = (ccipRead: CaptureOptions["ccipRead"]) => ccipRead !== undefined && ccipRead !== false

// Without `ccipRead` nothing was recorded, so the replay has nothing to answer and lets every lookup through.
const rulesOf = (ccipRead: CaptureOptions["ccipRead"]): ReplayRules =>
  isRecording(ccipRead)
    ? {
      anySender: typeof ccipRead === "object" ? ccipRead.anySender ?? [] : [],
      network: typeof ccipRead === "object" && ccipRead.network === true
    }
    : { anySender: [], network: true }

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex")

const factory = SetupModule.define()({
  name: "capture",
  identifier: "devnet/capture",
  version: "0.0.1",
  setup: (ctx, options) =>
    Effect.gen(function*() {
      const capture = options as unknown as CaptureOptions & { readonly install?: Install | undefined }
      const install = capture.install === undefined ? Effect.void : capture.install(ctx as never)
      const report = yield* pipeline(capture, ctx.client, install)
      if (report.source.chainId !== ctx.chain.chainId) {
        yield* Effect.logWarning(
          `capture: the source is chain ${report.source.chainId}, the target ${ctx.chain.chainId}; contracts that cache a chain-bound EIP-712 domain will differ`
        )
      }
      const data: Record<string, unknown> = {
        source: report.source,
        accounts: report.accounts,
        slots: report.slots,
        gateways: report.gateways
      }
      for (const [label, contract] of Object.entries(capture.contracts ?? {})) {
        data[label] = yield* (ctx as SetupContext<unknown>).at({ label, abi: contract.abi, address: contract.address })
      }
      return data
    }) as Effect.Effect<Record<string, never>, DevnetError.DevnetError, StartServices | Scope.Scope>,
  expose: (ctx, data, options) => {
    // Layers cached before gateways were recorded have none.
    const gateways = (data as { readonly gateways?: ReadonlyArray<GatewayAnswer> }).gateways ?? []
    const rules = rulesOf((options as unknown as CaptureOptions).ccipRead)
    replay(ctx.client, gateways, rules)
    return { ccipRead: ccipReadOf(gateways, rules) }
  }
})

/**
 * Captures real contracts' state into the chains it lists: fork the source at a pinned block, trace the sample
 * calls, copy what they read, run `install`, verify.
 *
 * **Details**
 *
 * The cache key holds the source's block, the samples, contracts, exclusions and the text of `install`, of a
 * samples function and of `reads`, never the URL or headers: changing one rebuilds the capture, changing the URL does
 * not.
 *
 * `reads` runs a script against the fork, such as your SDK's own reads: every `eth_call` its client sends (or a client
 * built on its `transport`) becomes a sample, labelled `read <n>`, so the copy holds every slot those calls touched.
 * With `ccipRead: true` the gateway answers its CCIP-Read lookups get are stored with the capture, keyed by gateway
 * URL, sender and calldata: the chain's own clients (`chain.client`, `chain.use`) answer those lookups themselves,
 * without the network, and `ccipRead` on the outputs is viem's option for a client of your own, such as an SDK's
 * (`createPublicClient({ transport, ccipRead: l1.capture.ccipRead })`). A lookup with no recorded answer fails
 * closed with `GatewayUnrecorded`, naming its URLs, sender and calldata, before any request leaves the process:
 * `ccipRead: { network: true }` lets it reach its gateways instead. A gateway that answers by calldata alone, such as
 * a DNSSEC oracle asked by whichever resolver forwarded the query, goes in `ccipRead: { anySender: [url] }` (the URL
 * as the contract names it), so its answers match a lookup from any sender. Gateway URLs live in the captured
 * contracts, so no local route could serve them without the client's help.
 *
 * `install` runs after the copy with the setup context, to add mocks, fund accounts or overlay feeds. Several
 * captures in one devnet need distinct `name`s.
 *
 * **Gotchas**
 *
 * The copy holds only what the samples read: a call the samples did not make may read a slot that is missing (zero)
 * on the copy, which `CaptureMismatch` reports for samples, not for other calls. A read script's calls with a state
 * override, or without `to`, are not samples. The replay fails closed on the chain's own clients too, so a chain that also serves
 * gateways of its own (another module's) needs `ccipRead: { network: true }`. Inside viem's local batch gateway (the
 * ENS Universal Resolver's), a failed lookup becomes that query's failure, with `GatewayUnrecorded`'s message as its
 * error string. Changing `ccipRead` changes the cache key, so it captures again. Results that depend on time
 * (staleness checks, TWAPs) can differ by design: use `verify: "code"` or exclude them. The fork runs anvil's
 * Ethereum rules.
 *
 * **Example** (Copy a token from mainnet)
 *
 * ```ts
 * import { encodeFunctionData, erc20Abi } from "viem"
 * import { capture } from "devnet/modules/capture"
 *
 * const usdc = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
 * capture({
 *   chains: ["l1"],
 *   fork: { url: process.env.MAINNET_RPC!, blockNumber: 21_000_000n },
 *   samples: [{ label: "supply", to: usdc, data: encodeFunctionData({ abi: erc20Abi, functionName: "totalSupply" }) }],
 *   contracts: { USDC: { address: usdc, abi: erc20Abi } }
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const capture = <
  const Chains extends string,
  const C extends Readonly<Record<string, ContractSpec>> = {},
  const Name extends string = "capture"
>(
  options: CaptureOptions<C> & {
    readonly name?: Name | undefined
    readonly chains: ReadonlyArray<Chains>
    readonly install?: Install | undefined
  }
): SetupModule.SetupModule<Name, Data<C>, Api, never, Chains, never, StartServices> => {
  const { install, name, reads, samples } = options
  const module = factory({
    ...options,
    // Secrets never reach the cache key or a log: the key sees "<redacted>".
    fork: {
      ...options.fork,
      url: secret(options.fork.url),
      headers: Object.fromEntries(
        Object.entries(options.fork.headers ?? {}).map(([key, value]) => [key, secret(value)])
      )
    },
    // Functions do not survive the key's canonical form: their text does.
    sources: {
      install: install === undefined ? null : sha256(install.toString()),
      samples: typeof samples === "function" ? sha256(samples.toString()) : null,
      reads: reads === undefined ? null : sha256(reads.toString())
    }
  } as never)
  return module.as(name ?? "capture") as never
}
